'use strict';
// Roost for Android on a real Android system: an emulator (Android 15, 1080x2400, 3-button navigation) in
// .github/workflows/phone-check.yml, started by hand. test/phone-app.test.js checks the same page in a desktop
// browser; this checks what only Android has: the strips behind the status and navigation bars, the keyboard, the Back
// button, the print screen, saved files, and the app updating itself. All data is the synthetic demo book.
// Taps and typing go through Android itself (adb input), so a button under a bar or behind another is a failure here.
// Needs: adb with one device, Playwright (NODE_PATH), qa/apks/new.apk (this code, a version above the published one)
// and qa/apks/old.apk (this code as version 1, which must update itself to the published version).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { desktop } = require('./desktop.js');
const { _android } = require('playwright');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'out'), PKG = 'com.lostak.roost';
fs.mkdirSync(OUT, { recursive: true });
const demo = require(path.join(ROOT, 'docs', 'demo-data.js'));
const P = require(path.join(ROOT, 'test', 'phoneparity.js'));
// a hung test phone never answers adb: no call waits for ever, so what was seen until then is still reported
const LIMIT = { timeout: 180000, killSignal: 'SIGKILL', maxBuffer: 1 << 26 };
const adbOnce = (...a) => execFileSync('adb', a, { encoding: 'utf8', ...LIMIT });
// the phone reaches the desktop through this same line (adb reverse), and a dropped line forgets it: made again each time, or
// nothing more arrives on the desktop for the rest of the run (Dec 28 2026)
let tied = false;
const tie = () => { tied = true; adbOnce('reverse', 'tcp:47813', 'tcp:47813'); };
const back = () => { try { adbOnce('reconnect', 'offline'); } catch { /* it may be back already */ } adbOnce('wait-for-device'); if (tied) tie(); };
// the line to the test phone can drop for a moment ("device offline") while the phone runs on: wait for it, ask once more
const adb = (...a) => { try { return adbOnce(...a); } catch (e) {
  // cut off in the middle of an answer (code 255, nothing said, Dec 27 2026): only a question is asked again, never a tap
  const cut = e.status === 255 && !String(e.stderr || '').trim() && a[0] === 'shell' && /^(dumpsys|getprop|pidof|cat|ls|logcat -d)\b/.test(a[1]);
  if (!cut && !/device offline|device '[^']*' not found|no devices/.test(String(e.stderr))) throw e;
  console.log('the line to the test phone dropped; waiting for it'); back(); return adbOnce(...a); } };
// 'am start -W' waits until the page is drawn, now and then for ever: a minute is enough, and what follows looks for itself
const sh = c => adb('shell', c.startsWith('am start -W ') ? `timeout 60 ${c} || true` : c);
const wait = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.error('phone-check: stuck, 36 minutes'); process.exit(1); }, 36 * 60000).unref();
let n = 0, bad = 0;
const ok = (v, m) => { n++; if (!v) bad++; console.log((v ? 'PASS ' : 'FAIL ') + m); };
const until = async (f, ms = 20000) => { const end = Date.now() + ms; for (;;) { try { const v = await f(); if (v) return v; } catch (e) {} if (Date.now() > end) return null; await wait(700); } };
// a picture of the screen, whole: a dropped line gives an empty or a cut one without an error (Dec 27 2026: "outside buffer bounds"),
// so it is looked at, and asked for again up to four times once the phone is back
const whole = b => b.length > 16 && (b.readUInt32BE(0) === 0x89504e47 ? b.includes('IEND', b.length - 12) : b.length >= b.readUInt32LE(0) * b.readUInt32LE(4) * 4 + 12);
const grab = (...how) => { for (let k = 1; ; k++) { let b = Buffer.alloc(0), why = 'a cut picture'; try { b = execFileSync('adb', ['exec-out', 'screencap', ...how], LIMIT); } catch (e) { why = String(e.stderr || e.message).trim(); }
  if (whole(b)) return b; if (k === 4) throw new Error(`no picture of the screen: ${why} (${b.length} bytes)`);
  console.log(`no picture (${why}); asking again`); back(); execFileSync('sleep', [String(2 * k)]); } };
const shot = name => { fs.writeFileSync(path.join(OUT, name + '.png'), grab('-p')); };
const screen = () => { const b = grab(), w = b.readUInt32LE(0), h = b.readUInt32LE(4), o = b.length - w * h * 4;
  return { w, h, at: (x, y) => [...b.subarray(o + (y * w + x) * 4, o + (y * w + x) * 4 + 3)] }; };
const version = () => Number((sh(`dumpsys package ${PKG}`).match(/versionCode=(\d+)/) || [])[1]);
const front = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/) || [''])[0];
const nodes = () => { let x = ''; try { x = adb('exec-out', 'uiautomator', 'dump', '/dev/tty'); } catch (e) {}
  return [...x.matchAll(/<node [^>]*>/g)].map(([t]) => { const g = k => (t.match(new RegExp(k + '="([^"]*)"')) || [])[1] || ''; const b = g('bounds').match(/\d+/g).map(Number);
    return { text: g('text') || g('content-desc'), x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1 }; }); };
// what Android does to an app's page when it needs the memory (the page's processes belong to nobody's app: root ends them)
const pageKilled = () => { const ids = [...sh('ps -A -o PID,NAME').matchAll(/^\s*(\d+)\s+\S*sandboxed_process\S*/gm)].map(m => m[1]); if (ids.length) sh(`su 0 kill -9 ${ids.join(' ')}`); return ids.length; };
const tapText = (rx, ms) => until(() => { const e = nodes().find(k => rx.test(k.text)); if (e) sh(`input tap ${e.x} ${e.y}`); return e; }, ms);

// "Pixel Launcher isn't responding" is the test phone being slow, and it lies over Roost and takes its taps: tap Wait.
// The same box about Roost itself is a failure.
const calm = async () => { for (let i = 0; i < 5; i++) { const w = (sh('dumpsys window windows').match(/Application Not Responding: [\w.]+/) || [''])[0]; if (!w) return;
  if (w.includes(PKG)) { ok(false, 'Roost answers'); } else console.log('closing:', w);
  await tapText(/^Wait$/, 5000); await wait(1500); } };

(async () => {
  sh('wm size 1080x2400; wm density 420; settings put secure show_ime_with_hard_keyboard 1');
  sh('settings put global hide_error_dialogs 1');   // the test phone's own launcher can be slow to start; its warning isn't Roost's
  sh('settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0');
  try { sh('cmd overlay enable com.android.internal.systemui.navbar.threebutton'); } catch (e) {}
  await wait(3000);
  try { adb('uninstall', PKG); } catch (e) {}
  adb('install', path.join(__dirname, 'apks', 'new.apk'));
  sh(`am start -W -n ${PKG}/.MainActivity`); await wait(15000); await calm(); shot('01-first-open');

  let [device] = await _android.devices(); device.setDefaultTimeout(30000);
  // the test phone sometimes drops Playwright's line to the page while Roost itself runs on: take a new line to the same
  // page and ask again. If Roost really went away there is no page to find, and that fails.
  let line = await (await device.webView({ pkg: PKG })).page();
  const again = async e => { if (!/has been closed|Target closed/.test(e.message)) throw e; console.log('line to the page dropped; Roost is', sh(`pidof ${PKG}`).trim() || 'gone'); if (tied) tie();
    // closed first: Playwright otherwise hands out the same dead line for as long as Roost's process is the same one
    await device.close().catch(() => {}); [device] = await _android.devices(); device.setDefaultTimeout(30000); line = await (await device.webView({ pkg: PKG })).page(); line.on('pageerror', x => { errors.push(x.message); console.log('page error:', x.message); }); };
  const page = new Proxy({}, { get: (_, k) => k === 'evaluate' || k === 'waitForFunction' ? (...a) => line[k](...a).catch(async e => { await again(e); return line[k](...a); })
    : typeof line[k] === 'function' ? line[k].bind(line) : line[k] });
  const errors = []; page.on('pageerror', e => { errors.push(e.message); console.log('page error:', e.message); });
  // polled by the clock: a test phone draws few frames, and Playwright's default waits for one each time
  const ready = (f, ms = 180000) => page.waitForFunction(f, null, { timeout: ms, polling: 500 });
  const state = async why => console.log(why, JSON.stringify(await page.evaluate(() => ({ url: location.href, ready: document.readyState, RM: typeof RM, shown: document.visibilityState, app: typeof RoostAndroid, text: document.body ? document.body.innerText.slice(0, 200) : '' })).catch(e => String(e))));
  await state('opened:'); await ready(() => window.RM && RM.readyP);
  // where the page sits on the glass: below the status bar, above the navigation bar
  const ins = sh('dumpsys window displays') + sh('dumpsys window'), S = screen();
  const frame = t => { const m = ins.match(new RegExp(`type=${t}[^\\n]*?frame=\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]`)); return m ? m.slice(1).map(Number) : null; };
  const st = frame('statusBars'), nv = frame('navigationBars'), top = st ? st[3] : 0, bottom = nv ? nv[1] : S.h;
  const v = await page.evaluate(() => ({ h: window.innerHeight, w: window.innerWidth, d: devicePixelRatio }));
  console.log('status bar ends', top, 'navigation bar starts', bottom, 'page', JSON.stringify(v));
  ok(top > 0 && bottom < S.h, 'this phone has a status bar and a navigation bar');
  ok(Math.abs(v.h * v.d - (bottom - top)) <= 4 && Math.abs(v.w * v.d - S.w) <= 4, `the page fills exactly the space between the bars (${Math.round(v.h * v.d)} of ${bottom - top} px)`);
  // found and scrolled to by the page itself: after a phone link Playwright's own finder waits for a page load that never comes
  const tap = async sel => { await calm();
    // a phone's row keeps its other buttons behind its "⋯", which a slow test phone draws a moment after the row: opened first, as a person would
    await page.evaluate(q => { const e = document.querySelector(q), r = e && !e.getClientRects().length && e.closest('.row-one:not(.row-open)'), m = r && r.querySelector('.row-more'); if (m) m.click(); }, sel);
    await page.waitForFunction(q => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }, sel, { timeout: 30000, polling: 300 });
    await page.evaluate(q => { const e = document.querySelector(q), b = e.getBoundingClientRect(); const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (b.top < 70 || b.bottom > innerHeight - 10 || !e.contains(at)) e.scrollIntoView({ block: 'center' }); }, sel);   // also from under the note with Undo (or the tap is Undo's), and from below a window's edge (or the tap is beside the window, and closes it)
    await wait(300);
    const r = await page.evaluate(q => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, sel); sh(`input tap ${Math.round(r[0] * v.d)} ${Math.round(top + r[1] * v.d)}`); await wait(700); };

  // a new agent's first look, before there is any book on the phone: sample numbers, and out of them again
  await page.evaluate(() => { localStorage.setItem('roost.tourSeen', '1'); RM.closeSync && RM.closeSync(); }); await wait(800); shot('02-first-visit');
  await tap('[data-sample="start"]');
  ok(await until(() => page.evaluate(() => !!(DATA && DATA.sample && DATA.statement_count > 20 && document.getElementById('sampleBar') && document.getElementById('content').offsetHeight)), 60000), 'sample numbers open in the app, with no statements on the phone');
  await page.evaluate(() => { RM.closeSync && RM.closeSync(); gotoView('welcome'); }); await wait(1500); shot('03-sample');
  const sb = await page.evaluate(() => { const b = document.querySelector('#sampleBar button').getBoundingClientRect(), s = document.getElementById('sampleBar').getBoundingClientRect(); return { left: s.left, right: s.right, W: innerWidth, h: b.height, recs: RM.recs.length, over: document.documentElement.scrollWidth - innerWidth }; });
  ok(sb.left >= 0 && sb.right <= sb.W && sb.h >= 24 && sb.over <= 1 && sb.recs === 0, `the bar that says so fits, and nothing went into the phone's own book (${JSON.stringify(sb)})`);
  await page.evaluate(() => gotoView('overview')); await wait(2000); shot('04-sample-overview');
  // long pages start short: ten of a list, a row's words over its whole width, a long note folded; each a tap from whole
  await page.evaluate(() => { gotoView('touch'); scrollTo(0, 0); }); await wait(1200); shot('04b-sample-list');
  const few = await page.evaluate(() => { const r = [...document.querySelectorAll('#tcList > .tc-row')], f = r[0], m = f.querySelector('.tc-main').getBoundingClientRect(), k = f.querySelector('.tc-key').getBoundingClientRect(), e = document.querySelector('#view-touch .mon-foot'), b = e.querySelector('.note-more'); return { rows: r.length, more: document.getElementById('tcMoreBtn').textContent, wide: m.width / f.clientWidth, above: k.bottom <= m.top + 1, note: e.clientHeight, said: b && b.textContent }; });
  ok(few.rows === 10 && /^Show all \d+$/.test(few.more) && few.wide > .98 && few.above && few.said === 'More' && few.note < 40, `Keep in touch starts with ten, its words over the whole width and its explanation in a line (${JSON.stringify(few)})`);
  await tap('#tcMoreBtn'); ok(await until(() => page.evaluate(() => document.querySelectorAll('#tcList > .tc-row').length > 20), 8000), 'Show all shows all of them');
  await tap('#view-touch .mon-foot .note-more'); ok(await until(() => page.evaluate(() => document.querySelector('#view-touch .mon-foot').clientHeight > 120), 5000), 'More opens the whole explanation'); shot('04c-sample-note');
  await page.evaluate(() => { gotoView('touch'); window.scrollTo(0, 0); }); await wait(600); await tap('#tcList .row-more'); ok(await until(() => page.evaluate(() => { const o = document.querySelector('#tcList .row-open'); return !!o && [...o.querySelectorAll('.act-x')].every(b => b.offsetHeight >= 40); }), 5000), 'the dots on a row show the rest of its buttons'); shot('p-row-open');
  await tap('#sampleBar button');
  ok(await until(() => page.evaluate(() => !!DATA && !DATA.sample && !DATA.statement_count && !document.getElementById('sampleBar') && document.getElementById('uploadModal').classList.contains('open')), 60000), 'Use my own statements leaves them and opens Add statements'); await wait(700); shot('05-own-statements');
  // "the desktop" is Roost's own server on this computer (qa/desktop.js), with the demo book, reached as over Tailscale
  const desk = await desktop({ recs: demo.recs }); ok(desk.count === demo.recs.length, `Roost on the desktop has the demo book (${desk.count} statements)`);
  tie();
  await page.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); } catch (e) {} });
  await page.reload({ timeout: 120000 }); await state('reloaded:'); console.log('version:', await page.evaluate(() => RoostAndroid.version())); await ready(() => window.RM && RM.readyP);
  await page.evaluate(() => RM.readyP.then(() => { window.__roostAuto = 1; return RM.sync(); }));
  await wait(5000); await state('synced:');
  await ready(() => typeof DATA !== 'undefined' && DATA && DATA.clients && DATA.clients.list && DATA.clients.list.length > 0);
  await page.evaluate(() => { RM.closeSync && RM.closeSync(); gotoView('welcome'); });
  await wait(1500);

  await calm();
  // a phone changes under an open app: a new network in another country, a Bluetooth keyboard, a folded screen. The page
  // stays as it is; it used to start again, and the words in a box were gone.
  await page.evaluate(() => { window.__same = 1; }); sh('wm size 1000x2400'); await wait(4000);
  ok(await page.evaluate(() => window.__same === 1 && innerHeight > 0), 'the page stays open when the phone\'s screen changes');
  sh('wm size 1080x2400'); await wait(4000);

  // as a person types: look at what arrived. A slow test phone's own keyboard sometimes swallows letters ("Noahd back"): then it's
  // typed once more, and said so. Swallowed twice, it's left as it is, and the checks after it fail.
  const inBox = () => page.evaluate(() => { const e = document.activeElement; return e && /^(INPUT|TEXTAREA)$/.test(e.tagName) ? e.value : null; }), plain = v => String(v).replace(/[^a-z0-9]/gi, '').toLowerCase();
  const type = async t => { const was = await inBox(), put = () => sh(`input text '${t.replace(/ /g, '%s')}'`); put(); if (was === null) return;
    const all = async () => { const v = await inBox(); return v === null || plain(v) === plain(was + t); };
    if (await until(all, 6000)) return; console.log(`letters lost on the way: "${await inBox()}" for "${was + t}"; typed again`);
    await page.evaluate(v => { const e = document.activeElement; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, was); put(); await until(all, 6000); };
  const keyboard = () => /mInputShown=true/.test(sh('dumpsys input_method'));
  const strips = async what => {
    const want = await page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map(Number)), s = screen();
    const near = c => c.every((q, i) => Math.abs(q - want[i]) <= 6), a = s.at(s.w >> 1, 6), b = s.at(12, s.h - 8);
    ok(near(a) && near(b), `${what}: the strips behind the bars are the page's colour (${want} above ${a} below ${b})`);
  };

  // every page, top and bottom, light and dark
  const views = (await page.evaluate(P.inventory)).views;
  for (const dark of [false, true]) {
    await page.evaluate(d => { if (document.body.classList.contains('dark') !== d) toggleTheme(); }, dark); await wait(900);
    await strips(dark ? 'dark' : 'light');
    for (const w of views) {
      await page.evaluate(x => { gotoView(x); window.scrollTo(0, 0); }, w); await wait(500);
      if (!dark) shot(`v-${w}-1top`); else shot(`w-${w}-dark`);
      if (dark) continue;
      const m = await page.evaluate(() => { window.scrollTo(0, 1e7); const a = document.querySelector('.view.active'), H = innerHeight;
        const last = [...a.querySelectorAll('button,a,td,li,p,h3')].filter(e => e.getClientRects().length && e.checkVisibility())   /* not what a closed list holds */
          .reduce((z, e) => { let b = e.getBoundingClientRect().bottom; for (let q = e.parentElement; q && q !== a; q = q.parentElement) if (getComputedStyle(q).overflowY !== 'visible') b = Math.min(b, q.getBoundingClientRect().bottom); return Math.max(z, b); }, 0);   /* a folded note's rest is no line on the page */
        return { last, H, over: document.documentElement.scrollWidth - innerWidth }; }); await wait(300);
      shot(`v-${w}-2end`);
      ok(m.last <= m.H + 1 && m.over <= 1, `${w}: the last line is above the navigation bar and nothing runs off the side (${Math.round(m.last)} of ${m.H}, ${m.over})`);
    }
  }
  await page.evaluate(() => { toggleTheme(); gotoView('agenda'); window.scrollTo(0, 0); }); await wait(800);

  // a to-do in plain words, typed on Android's keyboard
  const who = await page.evaluate(() => Todos.plainName(DATA.clients.list[0].client));
  await tap('#agNewBtn'); await until(keyboard, 8000); await wait(800);
  ok(keyboard(), 'the keyboard opens with the to-do box');
  await type('Call ' + who + ' tomorrow 2pm'); await wait(900); shot('t-todo-keyboard');
  const box = await page.evaluate(() => { const r = document.querySelector('#tdForm .td-save').getBoundingClientRect(), i = document.getElementById('tdIn').getBoundingClientRect(); return { save: r.bottom, input: i.bottom, H: innerHeight, read: document.getElementById('tdRead').textContent }; });
  ok(box.input < box.H && /tomorrow|2:00|2 PM/i.test(box.read), `the box and how it was read show above the keyboard ("${box.read.trim().slice(0, 80)}")`);
  console.log('Add button', Math.round(box.save), 'of', box.H, 'above the keyboard');
  await tap('#tdForm .td-save'); await until(() => page.evaluate(() => !document.getElementById('tdBg')), 8000);
  ok(await page.evaluate(() => !document.getElementById('tdBg') && /2:00/.test(document.getElementById('agBody').textContent)), 'the to-do is on the Agenda');
  await wait(600); shot('t-todo-added');

  // Scope of Appointment
  const soa = await page.evaluate(() => (document.querySelector('#soAddBtn').closest('.view') || {}).id.replace('view-', ''));
  await page.evaluate(x => { gotoView(x); window.scrollTo(0, 0); }, soa); await wait(600);
  await tap('#soAddBtn'); await type('Test Person'); await wait(700); shot('s-soa-keyboard');
  if (keyboard()) { sh('input keyevent 111'); await wait(700); }
  if (await page.evaluate(() => !document.getElementById('soForm'))) ok(false, 'closing the keyboard keeps the Scope of Appointment form open');
  else { shot('s-soa-form'); await tap('#soForm .td-save'); await wait(1200);
    ok(await page.evaluate(() => !document.getElementById('soBg') && /Test Person/.test(document.getElementById('soList').textContent)), 'the signed form is on the list'); shot('s-soa-saved'); }

  // a drive, from a long press on Roost's icon: typed on Android's keyboard, worth its miles at the IRS rate, then changed and undone
  sh(`am start -a android.intent.action.VIEW -n ${PKG}/.MainActivity --es open cost`); ok(await until(() => page.evaluate(() => !!document.getElementById('coForm') && document.activeElement.id === 'coIn'), 15000), 'the icon\'s Log a drive or cost opens its box');
  ok(await until(keyboard, 8000), 'with the keyboard up'); await type('34 miles to ' + who + ' and back'); await wait(1500); shot('k-drive-keyboard');
  const read = await page.evaluate(() => { const b = document.querySelector('#coForm .td-save').getBoundingClientRect(), i = document.getElementById('coIn').getBoundingClientRect(), r = document.getElementById('coRead'); return { save: Math.round(b.bottom), input: i.bottom, seen: r.getBoundingClientRect().bottom, H: innerHeight, text: r.innerText.replace(/\s+/g, ' ').trim(), rate: Costs.rateFor(isoToday()).cents }; });
  ok(/^68 miles . there and back . Today/.test(read.text) && read.text.includes('$' + (Math.round(68 * read.rate) / 100).toFixed(2)) && read.seen <= read.H, `the drive as it was read, above the keyboard ("${read.text.slice(0, 90)}")`);
  ok(read.save <= read.H, `Log it is above the keyboard (${read.save} of ${read.H})`);
  await tap('#coForm .td-save'); ok(await until(() => page.evaluate(() => !document.getElementById('coBg') && coData().items.length === 1 && coData().items[0].m === 68), 10000), 'the drive is in the log');
  await wait(900); shot('k-drive-logged');
  await tap('#coBox [data-co="new"]'); if (!(await until(keyboard, 6000))) await tap('#coIn'); await type('lunch 88.50 yesterday'); await wait(900); await tap('#coForm .td-save'); await until(() => page.evaluate(() => !document.getElementById('coBg')), 10000);
  ok(await page.evaluate(() => coData().items.length === 2 && Object.values(coData().years).reduce((s, y) => s + y.miles, 0) === 68), 'a cost beside it, and the year adds up');
  await page.evaluate(() => { const l = document.querySelector('.co-list'); l && l.scrollIntoView({ block: 'center' }); }); await wait(600); shot('k-log');
  await tap('.co-list .co-row'); await wait(900); if (keyboard()) { sh('input keyevent 111'); await wait(700); } if (!(await page.evaluate(() => !!document.getElementById('coForm')))) await tap('.co-list .co-row'); shot('k-drive-change');
  await tap('#coBg [data-co="delete"]'); ok(await until(() => page.evaluate(() => coData().items.length === 1), 10000), 'one deleted'); await wait(500); shot('k-undo');

  // a cost that repeats: typed once, in the log on each of its days; a new price from the next one on; still there after a restart
  { const auto = () => page.evaluate(() => coAuto().map(x => [x.t, x.a, x.d])), logged = () => page.evaluate(() => coData().items.filter(x => x.t === 'Dialer').map(x => [x.d, x.a]));
    const want = await page.evaluate(() => { const t = new Date(isoToday() + 'T00:00:00Z'), from = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 3, 1)); const d = []; for (let k = 0; k < 5; k++) d.push(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + k, 1)).toISOString().slice(0, 10)); return { month: from.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }), past: d.slice(0, 4).reverse(), next: d[4] }; });
    await page.evaluate(() => { gotoView('expenses'); window.scrollTo(0, 0); }); await wait(600); await tap('#coBox [data-co="new"]'); if (!(await until(keyboard, 6000))) await tap('#coIn'); await type(`dialer 89 every month since ${want.month}`); await wait(1200); shot('k-repeat-typed');
    ok(/^\$89\.00 . CRM \/ software . every month from .* 4 so far, \$356\.00 in all\./.test(await page.evaluate(() => document.getElementById('coRead').innerText.replace(/\s+/g, ' ').trim())), 'a cost that repeats is read, with what it comes to so far');
    await tap('#coForm .td-save'); await until(() => page.evaluate(() => !document.getElementById('coBg')), 10000); ok(JSON.stringify(await logged()) === JSON.stringify(want.past.map(d => [d, 89])), 'it is in the log on each of its days');
    await tap('#coBox [data-co="auto"]'); await wait(500); shot('k-repeat-list'); await tap('.co-autos .co-row'); await wait(1500); shot('k-repeat-next'); ok(!keyboard(), 'the whole box is seen, without the keyboard over it');
    ok(await page.evaluate(() => { const b = document.querySelector('#coForm .td-save').getBoundingClientRect(); return b.bottom <= innerHeight && document.getElementById('coDel').textContent === 'Skip this one'; }), 'the next one opens, with a way to skip it');
    await page.evaluate(() => { const i = document.getElementById('coNum'); i.focus(); i.value = '99'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await tap('#coForm .td-save'); await until(() => page.evaluate(() => !document.getElementById('coBg')), 10000);
    ok(JSON.stringify(await auto()) === JSON.stringify([['Dialer', 99, want.next]]) && (await logged()).every(x => x[1] === 89), 'a new price counts from the next one on');
    const kept = await page.evaluate(async () => { const d = await (await fetch('/api/data?t=' + Date.now())).json(); return [d.costs.items.filter(x => x.t === 'Dialer').length, d.costs.repeats.length]; }); ok(kept.join() === '4,1', 'and it is kept on the phone');
    await page.evaluate(async () => { for (const id of new Set([...coData().items, ...coAuto()].filter(x => x.t === 'Dialer').map(x => x.id.split('@')[0]))) await coPost({ action: 'delete', id }); }); ok(!(await auto()).length && !(await logged()).length, 'and gone when deleted'); }

  // Good to know and Call mode
  await page.evaluate(() => tdNoteOpen(DATA.clients.list[0].client)); await wait(500); await tap('#tdNote'); await type('Prefers mornings'); await wait(500); shot('g-note-keyboard');
  await page.evaluate(() => document.activeElement.blur()); await wait(600); await tap('#tdForm .td-save'); await wait(900);
  ok(await page.evaluate(() => tdNoteOf(DATA.clients.list[0].client) === 'Prefers mornings'), 'a Good to know note is kept');
  await page.evaluate(() => cmOpen('followups')); await wait(900); shot('c-callmode');
  await page.evaluate(() => cmClose()); await wait(400);

  // Call lists: make one with taps and Android's keyboard, call the first person, say how it went
  const at = sel => page.evaluate(q => { const e = [...document.querySelectorAll(q)].find(x => x.getClientRects().length); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), H: innerHeight }; }, sel);
  const gone = sel => until(() => page.evaluate(q => !document.querySelector(q), sel), 10000);
  await page.evaluate(() => { gotoView('lists'); window.scrollTo(0, 0); }); await wait(600);
  await tap('#lsNewBtn'); await wait(600); await tap('#lsNameIn'); await until(keyboard, 8000); await type('Dental calls'); await wait(900); shot('l-1-name-keyboard');
  const ni = await at('#lsNameIn'); ok(keyboard() && ni.top >= 0 && ni.bottom <= ni.H, `the name box shows above the keyboard (${ni.top}-${ni.bottom} of ${ni.H})`);
  await page.evaluate(() => document.activeElement.blur()); await wait(800);
  await tap('#lsRules [data-f="q"][data-v="6"]'); await wait(500); shot('l-2-rules');
  const fits = Number(await page.evaluate(() => document.querySelector('#lsCount b').textContent)), sv = await at('#lsForm .td-save');
  ok(fits > 0 && sv.bottom <= sv.H + 1, `the count and Make the list stay above the navigation bar (${fits} fit, button ends ${sv.bottom} of ${sv.H})`);
  await tap('#lsForm .td-save'); ok(await gone('#lsBg'), 'the list is made'); await wait(800); shot('l-3-list');
  ok(await page.evaluate(n => document.getElementById('lsName').textContent === 'Dental calls' && lsWork(lsList(_lsId)).rows.length === n, fits), `it has the ${fits} people the count promised`);
  const dial = await page.evaluate(() => { const a = document.querySelector('#lsRows a.nc-dial'); return a && a.getAttribute('href'); });
  if (dial) { await tap('#lsRows a.nc-dial'); ok(await until(() => !front().includes(PKG), 15000), `Call opens Android's dialer (${front().slice(0, 110)})`); await wait(1500); shot('l-4-dialer');
    for (let i = 0; i < 4 && !front().includes(PKG); i++) { sh('input keyevent KEYCODE_BACK'); await wait(1300); }
    ok(front().includes(PKG), 'Back from the dialer is Roost again'); await wait(800); shot('l-5-after-call'); }
  else console.log('no one on the list has a phone number in the demo book');
  if (await page.evaluate(() => !document.querySelector('#lsOuts'))) await tap('#lsRows .nc-open');
  await wait(700); const lsWho = await page.evaluate(() => document.getElementById('lsTitle').textContent); shot('l-6-person');
  await tap('#lsOuts [data-o="ok"]'); await gone('#lsBg'); await wait(1200);
  ok(await page.evaluate(w => { const r = lsWork(lsList(_lsId)).rows.find(x => x.p.name === w); return !!r && r.status === 'done'; }, lsWho), `Reached moves them to Done`); shot('l-7-reached');
  // nobody in the demo book has a phone number: give one, and it's back on the list ready to call
  if (!dial) { await page.evaluate(() => lsShowList(_lsId)); await tap('#lsRows .nc-open'); await wait(700); const who = await page.evaluate(() => document.getElementById('lsTitle').textContent);
    await tap('#lsOuts ~ [data-ls="phone"], #lsBg [data-ls="phone"]'); await until(keyboard, 8000); await wait(600); const pi = await at('#tcPhone'); shot('l-7b-phone');
    ok(keyboard() && pi.top >= 0 && pi.bottom <= pi.H, `the phone box shows above the keyboard (${pi.top}-${pi.bottom} of ${pi.H})`);
    await type('3035550142'); await wait(500); sh('input keyevent KEYCODE_ENTER');
    ok(await until(() => page.evaluate(w => { const t = document.getElementById('lsTitle'), c = document.querySelector('#lsBg .cm-call'); return !!t && t.textContent === w && !!c && c.getAttribute('href') === 'tel:+13035550142'; }, who), 10000), 'saved, and back on that person with a Call button'); shot('l-7c-back');
    await tap('#lsBg .cm-call'); ok(await until(() => !front().includes(PKG), 15000), `Call opens Android's dialer (${front().slice(0, 110)})`); await wait(1500); shot('l-4-dialer');
    for (let i = 0; i < 4 && !front().includes(PKG); i++) { sh('input keyevent KEYCODE_BACK'); await wait(1300); }
    ok(front().includes(PKG), 'Back from the dialer is Roost again'); await wait(800); await page.evaluate(() => { if (LS) lsClose(true); }); }
  await page.evaluate(() => { gotoView('lists'); window.scrollTo(0, 0); }); await tap('#view-lists [data-cm="start"]'); await wait(900); shot('l-8-callmode');
  ok(await page.evaluate(() => !!CM && CM.src.title && document.querySelectorAll('.cm-out').length >= 4), 'Call mode opens on the list, with its buttons'); 
  const out = await at('.cm-outs'); ok(out.bottom <= out.H + 1, `its buttons are above the navigation bar (${out.bottom} of ${out.H})`);
  sh('input keyevent KEYCODE_BACK'); await wait(900); ok(front().includes(PKG) && await page.evaluate(() => !CM && document.querySelector('.view.active').id === 'view-lists'), 'Back closes Call mode, and the list behind it stays'); await wait(400);
  await page.evaluate(() => { tdOpen({}); }); await wait(900); for (let i = 0; i < 2 && await page.evaluate(() => !!TD); i++) { sh('input keyevent KEYCODE_BACK'); await wait(1100); }   // the keyboard goes first, if it's up
  ok(front().includes(PKG) && await page.evaluate(() => !TD && document.querySelector('.view.active').id === 'view-lists'), 'Back closes a new to-do too');

  // New clients: open one, log a check-in
  await page.evaluate(() => { gotoView('newclients'); window.scrollTo(0, 0); }); await wait(700);
  const nc = await page.evaluate(() => { for (const k of ['call', 'all', 'wait', 'done']) { try { ncPick(k); } catch (e) {} if (document.querySelector('#ncList .nc-open')) return k + ' ' + document.querySelectorAll('#ncList .nc-open').length; } return ''; });
  console.log('new clients:', nc || 'none in the demo book', await page.evaluate(() => JSON.stringify(ncData().totals)));
  if (nc) { await tap('#ncList .nc-open'); await wait(800); shot('n-1-client'); const c = await at('#ncBg .td-card'); ok(c.top >= 0 && c.bottom <= c.H + 1, `the check-in card fits between the bars (${c.top}-${c.bottom} of ${c.H})`);
    if (await page.evaluate(() => { const e = document.querySelector('#ncOuts [data-o="ok"]'); return !!e; })) { const nm = await page.evaluate(() => document.getElementById('ncTitle').textContent); await tap('#ncOuts [data-o="ok"]'); await gone('#ncBg'); await wait(900); shot('n-2-logged');
      ok(await page.evaluate(n => ncData().people.some(p => p.name === n && p.steps.some(s => s.st === 'done' && s.on)), nm), 'All good is kept on that client'); }
    await page.evaluate(() => ncClose()); }

  // Both ways. What was done on the phone up to here is on the desktop; what's added there comes over; with no
  // connection it's kept, also when the app is closed, and sent by itself at the next opening.
  const J = x => JSON.stringify(x || ''), dc = () => desk.conf().profile || {};
  ok(await until(() => J(dc().touch).includes('3035550142'), 30000), 'the phone number typed on the phone is on the desktop');
  ok(J(dc().lists).includes('"o":"ok"') && J(dc().newclients).includes('"o":"ok"'), 'so are the call list, the call marked Reached and the check-in');
  const day = await page.evaluate(() => isoToday());
  desk.change(c => { c.profile.todos = require(path.join(ROOT, 'todos.js')).applyAction(c.profile.todos, { action: 'add', text: 'added at the desk', date: day }, day).state; });
  await page.evaluate(() => { gotoView('agenda'); window.scrollTo(0, 0); }); await tap('#rmSyncBtn'); await wait(700); await tap('#rmSyncGo');
  ok(await until(() => page.evaluate(() => JSON.stringify(DATA.todos || DATA.agenda).includes('added at the desk')), 30000), 'a to-do added on the desktop is on the phone after Sync'); shot('y-1-sync');
  await page.evaluate(() => RM.closeSync()); desk.line(false);
  const add = async t => { await tap('#agNewBtn'); await until(keyboard, 8000); await wait(500); await type(t); await wait(900); sh('input keyevent KEYCODE_ENTER'); await gone('#tdBg'); await wait(600); };
  await add('No signal here'); await wait(3500); await page.evaluate(() => window.scrollTo(0, 0)); await wait(500); shot('y-2-waiting');
  const chip = await page.evaluate(() => document.getElementById('srcChipTxt').textContent);
  ok(/Your changes go to the desktop when it answers/.test(chip) && !J(dc().todos).includes('No signal here'), `with no connection the page says the change is waiting (${chip})`);
  sh('input keyevent KEYCODE_HOME'); await wait(1500); sh(`am force-stop ${PKG}`); await wait(1000);
  desk.change(c => { c.profile.todos = require(path.join(ROOT, 'todos.js')).applyAction(c.profile.todos, { action: 'add', text: 'meanwhile at the desk', date: day }, day).state; });
  desk.line(true); sh(`am start -W -n ${PKG}/.MainActivity`);
  ok(await until(() => J(dc().todos).includes('No signal here'), 60000), 'closed and opened again: it reaches the desktop by itself');
  ok(['added at the desk', 'meanwhile at the desk', 'No signal here'].every(t => J(dc().todos).includes(t)), 'and nothing written on the desktop meanwhile is lost'); console.log('desktop heard:', desk.seen.join(', '));
  await calm(); await again(new Error('Target closed')); await ready(() => typeof DATA !== 'undefined' && DATA && DATA.clients && DATA.clients.list && DATA.clients.list.length > 0);
  await page.evaluate(() => gotoView('agenda')); ok(await until(() => page.evaluate(() => JSON.stringify(DATA.agenda).includes('meanwhile at the desk') && JSON.stringify(DATA.agenda).includes('No signal here')), 30000), 'the phone shows both'); await wait(800); shot('y-3-both');

  // Ask your book, typed
  await page.evaluate(() => { gotoView('insights'); }); await wait(700); await tap('#aiAskInput'); await until(keyboard, 8000); await type('how many clients do I have'); await wait(700); shot('q-1-typed');
  const qi = await at('#aiAskInput'); ok(qi.top >= 0 && qi.bottom <= qi.H, `the question box shows above the keyboard (${qi.top}-${qi.bottom} of ${qi.H})`);
  sh('input keyevent KEYCODE_ENTER'); await wait(1500); await page.evaluate(() => document.activeElement.blur()); await wait(700); shot('q-2-answer');
  const ans = await page.evaluate(() => document.getElementById('aiChat').innerText); ok(/\d/.test(ans), `it answers (${ans.replace(/\s+/g, ' ').slice(0, 140)})`);

  // A page opens on its figures, its whole text one tap away; the time range for its graphs is one tap too
  await page.evaluate(() => { pickRange('all'); gotoView('residuals'); scrollTo(0, 0); }); await wait(900); shot('r-1-page');
  const said = await page.evaluate(() => { const b = document.getElementById('rangeOpen'), r = b.getBoundingClientRect(); return { t: b.innerText, h: r.height, picks: !!document.getElementById('rangePicks').getClientRects().length, kpi: document.querySelector('#view-residuals .kpi').getBoundingClientRect().top / innerHeight }; });
  ok(/^Graphs: all time, by (week|month|quarter|year)$/.test(said.t.trim()) && said.h >= 40 && !said.picks && said.kpi < .5, `one line says what the graphs show, and the first figure is in the upper half of the screen (${JSON.stringify(said)})`); await tap('#rangeOpen'); await wait(300);
  const pg = await page.evaluate(() => { const q = [...document.querySelectorAll('#rangePicks button')].map(b => b.getBoundingClientRect()), k = document.querySelector('#view-residuals .kpi').getBoundingClientRect(); return { rows: new Set(q.map(r => Math.round(r.top))).size, left: Math.min(...q.map(r => r.left)), right: Math.max(...q.map(r => r.right)), W: innerWidth, kpi: k.top, H: innerHeight }; });
  ok(pg.rows === 1 && pg.left >= 0 && pg.right <= pg.W, `opened: the time range is one line (${JSON.stringify(pg)})`);
  await tap('#view-residuals .pi-more'); ok(await until(() => page.evaluate(() => { const e = document.querySelector('#view-residuals > .pi'); return /Less$/.test(e.innerText.trim()) && e.innerText.length > 150; }), 5000), 'More opens the page\'s whole text'); shot('r-2-more'); await tap('#view-residuals .pi-more');
  await tap('#rangePicks [data-range="12m"]'); ok(await until(() => page.evaluate(() => RANGE_PICK === '12m' && RANGE_END === DATA_MAX && Math.round(charts.resid.data.datasets[0].data.reduce((t, x) => t + x, 0) * 100) === Math.round(DATA.series.filter(r => r.date >= RANGE_START).reduce((t, r) => t + r.residual, 0) * 100)), 8000), '12 months: the bars add up to those statements'); await wait(900); shot('r-3-12-months'); await tap('#rangeOpen'); await page.evaluate(() => pickRange('all'));

  // Back goes back a page, it doesn't close Roost
  await page.evaluate(() => { gotoView('welcome'); }); await wait(400); await page.evaluate(() => { gotoView('agenda'); }); await wait(500);
  sh('input keyevent KEYCODE_BACK'); await wait(900);
  ok(front().includes(PKG) && await page.evaluate(() => document.querySelector('.view.active').id === 'view-welcome'), 'Back goes to the page before');

  // Android closes an app in the background when it needs the room, and builds the screen again for a new text size: Roost
  // opens on the page it showed, not at the start
  const came = async what => { await again(new Error('Target closed')); await ready(() => typeof DATA !== 'undefined' && DATA && DATA.clients && DATA.clients.list && DATA.clients.list.length > 0);
    ok(await until(() => page.evaluate(() => document.querySelector('.view.active').id === 'view-expenses'), 20000), `${what} Roost opens on the page you were on (${await page.evaluate(() => document.querySelector('.view.active').id + ' ' + location.hash)})`); };
  await page.evaluate(() => { gotoView('expenses'); window.__same = 1; }); await wait(800);
  sh('input keyevent KEYCODE_HOME'); await wait(3000); const pid = sh(`pidof ${PKG} || true`).trim(); sh(`am kill ${PKG}`); await wait(2000);
  ok(!!pid && sh(`pidof ${PKG} || true`).trim() !== pid, 'Android closed Roost in the background'); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(3000); await calm(); await came('closed by Android,');
  // the page runs in a process of its own, and Android takes that away first: the whole app used to close with it (Jan 1 2027)
  for (const away of [true, false]) {
    await page.evaluate(() => { gotoView('expenses'); window.__same = 1; }); await wait(800); const app = sh(`pidof ${PKG}`).trim(); if (away) { sh('input keyevent KEYCODE_HOME'); await wait(2500); }
    ok(pageKilled() > 0, 'the page is taken away ' + (away ? 'with Roost out of sight' : 'while you look at it')); await wait(2500); if (away) sh(`am start -W -n ${PKG}/.MainActivity`); await wait(3000); await calm();
    ok(front().includes(PKG) && sh(`pidof ${PKG} || true`).trim() === app, 'Roost itself goes on'); await came('with a new page,'); ok(await page.evaluate(() => !window.__same), 'a new page indeed'); }
  sh('settings put system font_scale 1.3'); await wait(6000); await calm(); await came('after a new text size,'); shot('z-larger-text');
  // both ends of Android's slider: Large (130%), and 200%, the most it goes to. Every figure whole, no sum over two lines.
  for (const scale of ['1.3', '2.0']) {
    if (scale !== '1.3') { sh(`settings put system font_scale ${scale}`); await wait(6000); await calm(); await came(`with the text at ${scale},`); }
    const at = await page.evaluate(() => location.hash), cut = await page.evaluate(async () => { const out = []; let two = 0; for (const v of ['overview', 'products', 'forecast', 'value', 'chargebacks', 'referrals', 'yearend']) { gotoView(v); await new Promise(r => setTimeout(r, 900));
      for (const x of document.querySelectorAll('.view.active table')) { if (x.classList.contains('c2')) two++; for (const c of x.querySelectorAll('td')) if (/\d/.test(c.textContent) && c.textContent.trim().length < 18 && c.clientWidth && c.scrollWidth > c.clientWidth + 1 && !c.classList.contains('mc-title')) out.push(v + ': ' + c.textContent.trim()); }
      for (const e of document.querySelectorAll('.view.active .kpi .val')) { if (!e.offsetWidth || /\s/.test(e.textContent.trim())) continue; const r = document.createRange(); r.selectNodeContents(e); const q = [...r.getClientRects()]; if ((q.length > 1 && q[q.length - 1].top - q[0].top > q[0].height * 0.6) || e.scrollWidth > e.clientWidth + 1) out.push(v + ' tile: ' + e.textContent.trim()); } } return { out, two }; });
    ok(!cut.out.length && cut.two > 0, `with the text at ${scale} every figure shows whole, on one line (${cut.two} tables two across; not whole: ${cut.out.slice(0, 4).join(', ') || 'none'})`);
    // no page pushed wider than the screen, and cards that stack only at the biggest letters
    const wide = await page.evaluate(async () => { const out = []; for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5))) { gotoView(v); await new Promise(r => setTimeout(r, 250)); const w = document.documentElement.scrollWidth - innerWidth; if (w > 1) out.push(`${v} by ${w}`); } return { out, big: document.documentElement.classList.contains('bt') }; });
    ok(!wide.out.length && wide.big === (scale === '2.0'), `with the text at ${scale} every page is as wide as the screen${wide.big ? ', its cards stacked' : ''} (${wide.out.slice(0, 5).join(', ') || 'none wider'})`);
    if (scale === '2.0') for (const v of ['reviews', 'followups', 'switches']) { await page.evaluate(v => { gotoView(v); const e = document.querySelector('.view.active :is(.rv-row,.fu-item,.sw-flow)'); if (e) e.scrollIntoView(); }, v); await wait(900); shot('z-stack-' + v); }
    await page.evaluate(() => { gotoView('overview'); document.querySelector('#yearTable, .view.active table').scrollIntoView(); }); await wait(900); shot('z-text-' + scale); await page.evaluate(() => { gotoView('yearend'); scrollTo(0, 0); }); await wait(900); shot('z-tiles-' + scale); await page.evaluate(h => { location.hash = h || '#/welcome'; }, at); await wait(900); }
  sh('settings put system font_scale 1.0'); await wait(6000); await calm(); await came('and back again,');
  await page.evaluate(() => { gotoView('agenda'); }); await wait(500);

  // Roost behind the phone's own lock (AppLock.kt): turned on with the PIN, open after a short look elsewhere, shut after a new start, and off again
  const seen = rx => nodes().some(k => rx.test(k.text)), lk = () => page.evaluate(() => { const c = document.getElementById('rmLock'); return [document.getElementById('rmLockBox').hidden, c.checked, c.disabled, document.getElementById('rmLockHint').textContent]; });
  // Android's own PIN screen is protected: its words can't be read and its picture is black, so it is known by its window
  const focus = () => (sh('dumpsys window').match(/mCurrentFocus=[^\n]*/g) || []).join(' '), asks = () => /BiometricPrompt|ConfirmDeviceCredential|ConfirmLockPassword/.test(focus());
  const pin = async () => { await until(asks, 15000); await wait(800); sh('input text 2468'); await wait(600); sh('input keyevent KEYCODE_ENTER'); await wait(2500); };
  await page.evaluate(() => RM.openSync()); await wait(800); ok((b => !b[0] && !b[1] && b[2] && /settings first/.test(b[3]))(await lk()), 'a phone without a PIN: the lock says to set one first'); await page.evaluate(() => RM.closeSync());
  sh('locksettings set-pin 2468'); await wait(1500); sh('input keyevent KEYCODE_HOME'); await wait(1500); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(1500); await calm(); await again(new Error('Target closed')); await page.evaluate(() => { location.reload(); }); await wait(4000); await again(new Error('Target closed')); await ready(() => typeof DATA !== 'undefined' && DATA && DATA.clients && window.RM); await wait(1500);
  await page.evaluate(() => { RM.openSync(); document.getElementById('rmLockBox').scrollIntoView({ block: 'center' }); }); await wait(900); shot('v-1-lock-setting'); ok(!(await lk())[2], 'with a PIN it can be turned on');
  await tap('#rmLock'); await wait(2500); shot('v-2-asks'); ok(await until(asks, 15000), `turning it on asks for the PIN (${focus().slice(0, 120)})`); await pin(); ok(await until(async () => (await lk())[1], 10000), 'on, once the phone said yes'); ok(!seen(/Roost is locked/), 'and Roost stays open');
  await page.evaluate(() => { RM.closeSync(); gotoView('agenda'); }); sh('input keyevent KEYCODE_HOME'); await wait(4000); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(2500); ok(!asks() && !seen(/Roost is locked/), 'a short look elsewhere: still open');
  sh(`am force-stop ${PKG}`); await wait(1500); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(6000); await calm(); shot('v-3-shut'); ok(await until(asks, 15000), `a new start asks for the PIN (${focus().slice(0, 120)})`);
  sh('input keyevent KEYCODE_BACK'); await wait(1500); sh('input keyevent KEYCODE_BACK'); await wait(2000); if (!front().includes(PKG)) { sh(`am start -W -n ${PKG}/.MainActivity`); await wait(3000); sh('input keyevent KEYCODE_BACK'); await wait(2000); }
  shot('v-4-cover'); { const t = nodes().map(k => k.text); ok(t.includes('Roost is locked') && t.includes('Unlock'), `without it the cover stays (${t.filter(Boolean).slice(0, 6).join(', ')})`); }
  await tapText(/^Unlock$/, 8000); await wait(2500); await pin(); ok(await until(() => !seen(/Roost is locked/), 10000), 'the PIN opens it'); await again(new Error('Target closed')); await ready(() => typeof DATA !== 'undefined' && DATA && DATA.clients && window.RM); shot('v-5-open');
  await page.evaluate(() => { RM.openSync(); document.getElementById('rmLockBox').scrollIntoView({ block: 'center' }); }); await wait(900); await tap('#rmLock'); ok(await until(async () => !(await lk())[1], 8000), 'off again'); await page.evaluate(() => RM.closeSync()); sh('locksettings clear --old 2468'); await wait(1500);

  // Print / PDF
  await page.evaluate(() => gotoView('agenda')); await wait(500); await tap('#agPrintBtn');
  ok(await until(() => /printspooler/.test(front()), 20000), `Print opens Android's print screen (${front().slice(0, 120)})`);
  await wait(5000); shot('p-print');
  for (let i = 0; i < 3 && !front().includes(PKG); i++) { sh('input keyevent KEYCODE_BACK'); await wait(1500); }
  ok(front().includes(PKG) && await until(() => page.evaluate(() => !window.matchMedia('print').matches), 8000), 'closing the print screen gives the normal page back');

  // a file from Roost lands in Downloads, with its own kind
  await page.evaluate(() => agSaveIcs()); await wait(3000); shot('d-calendar');
  const dl = sh("content query --uri content://media/external/downloads --projection _display_name:mime_type");
  ok(/agenda[^\n]*\.ics, mime_type=text\/calendar/.test(dl), `the calendar file is in Downloads as a calendar file (${dl.trim().slice(0, 200)})`);
  for (let i = 0; i < 3 && !front().includes(PKG); i++) { sh('input keyevent KEYCODE_BACK'); await wait(1200); }
  // Numbers from the phone's own contacts: Android asks, the clients among them are found, only what's saved is kept
  const noNum = await page.evaluate(() => tcData().clients.filter(c => !c.phone && !c.b).slice(0, 2).map(c => ({ id: c.id, name: c.name })));
  [[noNum[0].name, '3035550171', '1950-04-05'], [noNum[1].name, '3035550172', ''], ['Zed Plumber', '3035550173', '']].forEach(([name, tel, b]) => {
    const C = 'content://com.android.contacts', q = t => `'${t}'`;
    sh(`content insert --uri ${C}/raw_contacts --bind account_type:n: --bind account_name:n:`);
    const id = Math.max(...[...sh(`content query --uri ${C}/raw_contacts --projection _id`).matchAll(/_id=(\d+)/g)].map(x => +x[1])), add = (type, ...v) => sh(`content insert --uri ${C}/data --bind raw_contact_id:i:${id} --bind mimetype:s:vnd.android.cursor.item/${type} ${v.map(x => '--bind ' + q(x)).join(' ')}`);
    add('name', 'data1:s:' + name); add('phone_v2', 'data1:s:' + tel, 'data2:i:2'); if (b) add('contact_event', 'data1:s:' + b, 'data2:i:3');
  });
  await page.evaluate(() => { gotoView('touch'); window.scrollTo(0, 0); }); await wait(800); await tap('#tcPasteBtn'); await wait(700); await tap('#tcCtBtn');
  ok(await tapText(/^allow$/i, 20000), 'Roost asks before it reads the contacts'); ok(await until(() => page.evaluate(() => document.querySelectorAll('#tcPvList input:checked').length === 2), 20000), 'and finds the clients among them'); shot('t-1-contacts');
  ok(await page.evaluate(() => /1 contact not a client/i.test(document.getElementById('tcPvSum').textContent) && !/Zed/.test(document.getElementById('tcPvList').textContent)), 'someone who is not a client is only counted');
  await tap('#tcPvSave'); ok(await until(() => page.evaluate(w => { const c = i => tcData().clients.find(x => x.id === w[i].id); return c(0).phone === '3035550171' && c(0).b === '04-05' && c(1).phone === '3035550172'; }, noNum), 15000), 'their numbers and the birthday are saved'); await wait(800); shot('t-2-saved');
  // and the other way round: everybody with a number in one contacts file, which the phone's own contacts app opens by itself
  { const many = await page.evaluate(() => vcList().length); await page.evaluate(() => tcOpenPaste()); await wait(900); await tap('#tcVcBtn'); const there = await until(() => !front().includes(PKG), 15000), f = front(); await wait(1500); shot('t-3-contacts-out');
    const row = (sh('content query --uri content://media/external/downloads --projection _display_name:mime_type').match(/_display_name=(roost-clients-[^,]*\.vcf), mime_type=(\S+)/) || []); ok(/^text\/(?:x-)?vcard$/.test(row[2] || ''), `the contacts file is in Downloads as one (${row[1]}, ${row[2]})`);
    ok(sh(`grep -c "^FN:" "/sdcard/Download/${row[1]}"`).trim() === String(many), `with all ${many} of them in it`); ok(there, `the contacts app takes it (${f.slice(0, 160)})`);
    for (let i = 0; i < 4 && !front().includes(PKG); i++) { sh('input keyevent KEYCODE_BACK'); await wait(1200); } await page.evaluate(() => tcClosePaste()); }
  // "Your day" on the home screen: put there from Agenda, the day's lines on it, each a tap from its place, + for a new to-do
  const home = async () => { sh('input keyevent KEYCODE_HOME'); await wait(2500); await calm(); }, words = () => nodes().map(k => k.text).filter(Boolean);
  // back from another app: that one first gets to finish opening, or it lands on top of Roost a moment later
  const back = async () => { await wait(2500); for (let i = 0, still = 0; i < 6 && still < 2; i++) { if (front().includes(PKG)) still++; else { still = 0; sh(`am start -W -n ${PKG}/.MainActivity`); await inRoost(); } await wait(1200); } return inRoost(); };
  const inRoost = () => until(() => front().includes(PKG), 15000), tdHas = v => until(() => page.evaluate(x => { const i = document.getElementById('tdIn'); return !!i && (x == null ? !i.value : i.value.includes(x)); }, v), 15000);
  await page.evaluate(() => { gotoView('agenda'); window.scrollTo(0, 0); }); await wait(700); await tap('#agWidBtn');
  ok(await tapText(/^(add to home screen|add automatically|add)$/i, 20000), 'Agenda offers the widget and Android asks to add it'); await wait(3000); await home(); shot('y-5-widget');
  const lines = words(), first = await page.evaluate(() => DATA.agenda.items.filter(i => i.task && i.days === 0).map(i => i.title)); console.log('on the home screen:', lines.slice(0, 30).join(' | '));
  ok(lines.some(t => /^\w{3}, \w{3} \d+$/.test(t)) && lines.some(t => /\d+ (today|late)|Nothing due today/.test(t)), 'the day and what is due stand on it'); ok(first.some(t => lines.includes(t)), `so do today's lines (${first.slice(0, 3).join(', ')})`);
  ok(await tapText(/^New to-do$/, 10000) && await inRoost() && await tdHas(null), 'its + opens a new to-do'); ok(await until(keyboard, 10000), 'with the keyboard up'); shot('y-6-new');
  await type('From the home screen'); await wait(900); sh('input keyevent KEYCODE_ENTER'); await gone('#tdBg'); await wait(1500); await home(); await wait(1500); shot('y-7-widget-new');
  ok(words().includes('From the home screen'), 'the new to-do is on the widget');
  ok(await tapText(/^From the home screen$/, 10000) && await inRoost() && await tdHas('From the home screen'), 'a tap on it opens that to-do'); await page.evaluate(() => tdClose());
  await home(); sh(`am kill ${PKG}`); await wait(1500); ok(await tapText(/^From the home screen$/, 10000) && await inRoost(), 'with Roost closed the row opens it'); await again(new Error('Target closed')); ok(await until(() => page.evaluate(() => (document.getElementById('tdIn') || {}).value === 'From the home screen'), 40000), 'at that to-do'); shot('y-8-cold');
  await page.evaluate(() => tdClose()); sh('cmd uimode night yes'); await home(); shot('y-9-widget-dark'); sh('cmd uimode night no'); await wait(1500);
  // the icon's shortcuts: with Roost open the same page goes there; closed, the way the launcher does it (a new task)
  sh(`am start -a android.intent.action.VIEW -n ${PKG}/.MainActivity --es open ask`); ok(await until(() => page.evaluate(() => document.querySelector('.view.active').id === 'view-insights'), 15000), 'the icon\'s Ask your book opens it'); await wait(800);
  await home(); sh(`am force-stop ${PKG}`); await wait(1500); sh(`am start -a android.intent.action.VIEW -f 0x1000C000 -n ${PKG}/.MainActivity --es open calls`); await inRoost(); await again(new Error('Target closed'));
  ok(await until(() => page.evaluate(() => document.querySelector('.view.active').id === 'view-lists'), 30000), 'and with Roost closed its Call lists'); await wait(800);
  // A to-do with a time reminds at that time: on the page while Roost is on screen, by the phone when it is closed
  { const clock = m => sh(`date -d @$(($(date +%s) + ${m * 60})) +%H:%M`).trim(), shade = () => sh('dumpsys notification --noredact').split('NotificationRecord(').filter(r => r.includes(`pkg=${PKG}`));
    const add = async (o, m) => { await page.evaluate(([x, t]) => tdOpen({ client: x.cid && tdClients().find(c => c.id === x.cid).name, text: `${x.text} today ${t}` }), [o, clock(m)]); await wait(700); };
    await page.evaluate(() => { gotoView('agenda'); window.scrollTo(0, 0); }); await add({ text: 'Water the plants' }, 2); await tap('#tdRem');
    ok(await tapText(/^allow$/i, 20000), 'Android asks whether Roost may remind you'); ok(await until(() => page.evaluate(() => document.getElementById('tdRem').checked && tdRemOn()), 10000), 'and reminders are on'); shot('y-R1-box'); await tap('.td-save'); await gone('#tdBg');
    await add({ cid: noNum[0].id, text: 'call about the card' }, 4); await tap('.td-save'); await gone('#tdBg'); await add({ text: 'Post the forms' }, 4); await tap('.td-save'); await gone('#tdBg');
    ok(await until(() => page.evaluate(() => (document.getElementById('tdDue') || { innerText: '' }).innerText.includes('Water the plants')), 150000) && !shade().length, 'on screen the page says it, and the phone doesn\'t say it too'); shot('y-R2-page');
    const due = await at('#tdDue').catch(() => null); ok(due && due.top >= 0 && due.bottom <= due.H, 'clear of the status bar'); if (due) { await tap('#tdDue [data-td="done"]'); await gone('#tdDue'); }
    await home(); sh(`am kill ${PKG}`); ok(await until(() => shade().length >= 2, 240000), 'with Roost closed the phone says both others at their time'); await wait(1500);
    sh('cmd statusbar expand-notifications'); await wait(2500); const seen = words(); shot('y-R3-shade'); console.log('in the shade:', seen.slice(0, 24).join(' | '));
    ok(seen.includes('Post the forms') && seen.some(t => /: call about the card$/i.test(t)), 'what to do stands there');
    const call = shade().find(r => /about the card/i.test(r)) || ''; ok(/"Call"/.test(call) && /"In 10 minutes"/.test(call) && !/"Call"/.test(shade().find(r => /Post the forms/.test(r)) || ''), 'a client\'s has Call; every one can wait ten minutes');
    ok(await tapText(/^Post the forms$/, 10000) && await inRoost(), 'a tap opens Roost'); await again(new Error('Target closed')); ok(await tdHas('Post the forms'), 'at that to-do'); await page.evaluate(() => tdDone(TD.id)); await gone('#tdBg');
    ok(await until(() => page.evaluate(() => RoostAndroid.remindAllowed()), 5000) && await until(() => !shade().some(r => /Post the forms/.test(r)), 15000), 'done: it leaves the shade'); }
  // A statement added by mistake: taken out on the phone and put back; and a page found in Search by another name for it
  { const count = () => page.evaluate(() => [DATA.statement_count, DATA.review.set_aside.length]), [all] = await count();
    await page.evaluate(() => { gotoView('review'); const d = document.querySelector('#saList .sa-year'); if (!d.open) d.querySelector('summary').click(); document.querySelector('#saCard').scrollIntoView(); }); await wait(900); shot('y-S1-statements');
    await tap('#saList [data-sa=out]'); ok(await until(async () => String(await count()) === `${all - 1},1`, 15000), 'a statement taken out: one fewer in the figures'); await wait(700); shot('y-S2-taken-out');
    await tap('#saList [data-sa=back]'); ok(await until(async () => String(await count()) === `${all},0`, 15000), 'and put back');
    await page.evaluate(() => { openCmdk(); const i = document.getElementById('cmdkInput'); i.value = 'where do i put my mileage'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(900); shot('y-S3-search');
    ok(await page.evaluate(() => /Log a drive or a cost/.test(document.querySelector('#cmdkList .cmdk-item').innerText)), 'Search says how for "where do I put my mileage"'); await tap('#cmdkList .cmdk-item'); ok(await until(() => page.evaluate(() => document.querySelector('.view.active').id === 'view-expenses'), 10000), 'and a tap opens it'); }
  // A copy of everything, opened again by the phone's own browser engine: what was typed since makes way for what the copy holds, and Undo
  { await page.evaluate(async () => { const u = RoostCore.buildExportZip(RM.recs.slice(), Object.assign({}, RM.cfg), isoToday(), null).zip; window.__copy = new File([u.buffer.slice(u.byteOffset, u.byteOffset + u.length)], 'roost-export.zip');
      await fetch('/api/todos', { method: 'POST', body: JSON.stringify({ action: 'add', text: 'Typed after the copy', date: '2030-01-02' }) }); openUpload(); await bbOpen(window.__copy); });
    const typed = () => page.evaluate(() => JSON.stringify(RM.cfg.profile.todos || {}).includes('Typed after the copy')); ok(await until(typed, 10000), 'something typed after the copy was made'); await wait(700); shot('y-S4-copy'); await tap('#bbSet'); await tap('[data-bb=go]');
    ok(await until(() => page.evaluate(() => /^It.s back/.test((document.querySelector('.bb-h') || {}).innerText || '') && /here already/.test(document.querySelector('.bb-at').innerText)), 30000) && !(await typed()), 'a copy brought back: every statement was here, what was typed is as in the copy'); shot('y-S5-back');
    await tap('[data-bb=undo]'); ok(await until(typed, 15000), 'and Undo gives back what was typed since'); await page.evaluate(async () => { closeUpload(); const x = RM.cfg.profile.todos.i.find(i => i.t === 'Typed after the copy'); await fetch('/api/todos', { method: 'POST', body: JSON.stringify({ action: 'delete', id: x.id }) }); }); await wait(900); }
  // A drive recorded on the way: the test phone is driven up a road, first with Roost open, then stopped and opened again, then with the screen off
  { let y = 0, mock = false; const lat = () => (40 + y / 111195).toFixed(6), geo = () => mock ? sh(`cmd location providers set-test-provider-location gps --location ${lat()},-105.25 --accuracy 5`) : adb('emu', 'geo', 'fix', '-105.25', lat()), drive = async n => { for (let i = 0; i < n; i++) { y += 150; geo(); await wait(3500); } };
    const strip = () => page.evaluate(() => { const e = document.getElementById('coDrive'); return e.hidden ? '' : e.innerText.replace(/\s+/g, ' '); }), miles = async () => parseFloat(await strip()) || 0;
    geo(); await page.evaluate(() => { gotoView('expenses'); window.scrollTo(0, 0); coOpen({}); }); await wait(900); shot('y-F-record'); await tap('#coRecord');
    ok(await tapText(/^while using the app$/i, 20000), 'Android asks whether Roost may see where the phone is'); ok(await until(async () => /^0 miles Recording your drive/.test(await strip()), 20000), 'and the drive is being recorded');
    await wait(6000); await drive(6);
    if (await miles() < 0.3) { console.log('the test phone\'s own GPS says nothing; a made-up one instead'); sh('appops set com.android.shell android:mock_location allow; cmd location providers add-test-provider gps; cmd location providers set-test-provider-enabled gps true'); mock = true; geo(); await wait(3000); await drive(6); }
    ok(await until(async () => await miles() >= 0.4, 15000), `the miles go up on the way (${await strip()})`); shot('y-G-driving');
    const was = await miles(); sh(`am force-stop ${PKG}`); await wait(1500); sh(`am start -W -n ${PKG}/.MainActivity`); await again(new Error('Target closed')); ok(await until(async () => await miles() >= was - 0.05 && /Recording/.test(await strip()), 40000), `stopped on the way and opened again it goes on (${await strip()})`);
    // a test phone has no lock screen until it is told to; without one it wakes on its home screen, where nothing stands
    await wait(4000); await home(); sh('locksettings set-disabled false'); sh('input keyevent KEYCODE_SLEEP'); await drive(10); sh('input keyevent KEYCODE_WAKEUP'); await wait(2500); shot('y-H0-locked'); ok(/(isStatusBarKeyguard|mShowingLockscreen|mDreamingLockscreen|KeyguardShowing|showing)=true/.test(sh('dumpsys window policy; dumpsys window | grep -i keyguard')), 'the phone is locked'); ok(await until(() => words().includes('Recording your drive'), 15000), 'it stands on the locked screen too'); sh('wm dismiss-keyguard'); sh('locksettings set-disabled true'); await wait(2500); sh('cmd statusbar expand-notifications'); await wait(2500); shot('y-H-shade');
    const seen = words(); ok(seen.includes('Recording your drive') && seen.some(t => /^1\.[4-6] miles$/.test(t)), `with the screen off it counts on: 1.5 miles (${seen.filter(t => /mile/.test(t)).join(', ')})`);
    ok(words().some(t => /^stop and log$/i.test(t)), 'with Stop and log right there, not folded away');
    ok(await tapText(/^stop and log$/i, 15000) && await inRoost() && await until(() => page.evaluate(() => /^1\.[4-6] miles to $/.test((document.getElementById('coIn') || {}).value || '')), 20000), 'Stop and log opens the box with the miles in it'); ok(await until(keyboard, 8000), 'ready to type where to'); await wait(800); shot('y-I-log');
    await type('the bank'); await wait(900); sh('input keyevent KEYCODE_ENTER'); await gone('#coBg'); ok(await page.evaluate(() => { const x = coData().items[0]; return x.t === 'The bank' && x.m >= 1.4 && x.m <= 1.6 && document.getElementById('coDrive').hidden && RoostAndroid.driveState() === ''; }), 'it is in the log, and nothing of it stays'); await wait(1200); shot('y-J-logged');
    ok(await until(() => !/ServiceRecord.*DriveService/.test(sh(`dumpsys activity services ${PKG}`)), 15000), 'the phone\'s location is let go'); sh('cmd statusbar collapse'); }
  // A photo of a receipt: taken with the phone's own camera with the desktop out of reach, then one picked from the phone's pictures
  { const paper = require('./receipt-photo.js'), day = await page.evaluate(() => new Date(Date.parse(isoToday() + 'T00:00:00Z') - 3 * 864e5).toISOString().slice(0, 10)), [y, mo, dd] = day.split('-');
    const file = path.join(OUT, 'receipt-demo.jpg'), pic = '/sdcard/Pictures/receipt-demo.jpg'; fs.writeFileSync(file, Buffer.from((await page.evaluate(paper.draw, `${mo}/${dd}/${y}`)).split(',')[1], 'base64')); sh('mkdir -p /sdcard/Pictures'); adb('push', file, pic); sh(`content call --uri content://media --method scan_file --arg ${pic}`);
    const thumb = () => page.evaluate(() => { const i = document.querySelector('#coShot img'); return !!i && i.complete && i.naturalWidth > 0; }), newest = () => page.evaluate(() => coData().items.find(x => x.t === 'Lunch') || {});
    desk.line(false); await page.evaluate(() => { gotoView('expenses'); window.scrollTo(0, 0); coOpen({}); }); await wait(900); if (!keyboard()) await tap('#coIn'); await type('lunch 24.50'); await wait(900); shot('y-P1-box'); await tap('[data-co="shot"]');
    await until(() => nodes().some(k => /^camera$/i.test(k.text)), 20000); shot('y-P2-choose'); ok(await tapText(/^camera$/i, 10000), 'Photo of the receipt offers the phone\'s camera');
    const inCamera = async mid => { let taken = false; for (let i = 0; i < 25 && !front().includes(PKG + '/.MainActivity'); i++) { await calm(); const k = nodes(), press = rx => { const e = k.find(q => rx.test(q.text)); if (e) sh(`input tap ${e.x} ${e.y}`); return !!e; };
      if (press(/^(next|allow|got it|ok|while using the app|only this time|turn on|no thanks)$/i)) { await wait(1500); continue; } if (press(/^(done|save|accept)$/i)) { await wait(2500); continue; }
      if (!taken && press(/shutter|^take photo$|^photo$/i)) { taken = true; await wait(4000); shot('y-P3-camera'); if (mid) { mid(); mid = null; await wait(1000); } continue; } if (i === 8 || i === 16) { console.log('in the camera:', k.map(q => q.text).filter(Boolean).slice(0, 20).join(' | ')); shot('y-P3-stuck' + i); taken = false; } await wait(1500); } };
    await inCamera();
    ok(await until(thumb, 20000), 'the photo taken is with the cost'); await wait(700); shot('y-P4-with-photo'); await tap('#coForm .td-save'); await gone('#coBg');
    const one = await newest(); ok(one.a === 24.5 && /^[0-9a-f]{16}$/.test(one.f) && await page.evaluate(() => RoostAndroid.waitingReceipts()) === 1 && !desk.receipts().length, `in the log, and it waits for the desktop (${JSON.stringify(one)})`); await wait(1000); shot('y-P5-logged');
    // the camera needs the room, and Android takes Roost's page away meanwhile: the photo is there all the same, on a new cost
    await page.evaluate(() => coOpen({})); await wait(900); await tap('[data-co="shot"]'); await until(() => nodes().some(k => /^camera$/i.test(k.text)), 20000); await tapText(/^camera$/i, 10000); let ended = 0; await inCamera(() => { ended = pageKilled(); }); await wait(4000); await calm(); await again(new Error('Target closed'));
    await ready(() => typeof DATA !== 'undefined' && DATA && DATA.costs); ok(ended > 0 && await until(thumb, 30000), 'a photo taken while Android took the page away is not lost'); shot('y-P5-after-camera'); await page.evaluate(() => { const b = document.querySelector('#coBg [data-co="close"]'); if (b) b.click(); }); await gone('#coBg');
    const store = sh(`run-as ${PKG} ls files/receipts/new`).trim(); ok(store === one.f + '.jpg', `kept in Roost's own storage (${store})`);
    desk.line(true); await page.evaluate(() => RM.sendReceipts()); ok(await until(() => page.evaluate(() => RoostAndroid.waitingReceipts() === 0), 60000) && desk.receipts().join() === one.f + '.jpg', 'then the desktop has it, once');
    // not on the phone any more, as with one added on the desktop: it comes from there
    sh(`run-as ${PKG} rm files/receipts/kept/${one.f}.jpg`); await page.evaluate(id => coOpen({ id }), one.id); ok(await until(thumb, 30000), 'one that is only on the desktop comes over'); await wait(500); if (keyboard()) { sh('input keyevent 111'); await wait(700); }
    if (await page.evaluate(() => !document.getElementById('coForm'))) ok(false, 'closing the keyboard keeps the cost open'); await tap('#coShot .co-thumb'); await wait(900); shot('y-P6-look'); await tap('[data-co="lookoff"]');
    await tap('[data-co="unshot"]'); await tap('[data-co="shot"]'); await until(() => nodes().some(k => /^camera$/i.test(k.text)), 20000); await wait(800); console.log('to pick from:', words().slice(0, 14).join(' | ')); await tapText(/^(files|media picker|photo picker|photos|gallery)$/i, 10000); await wait(3000); shot('y-P7-pictures');
    console.log('pictures:', words().slice(0, 24).join(' | ')); const choose = async () => { const hit = await tapText(/receipt-demo|^photo taken on|^media item/i, 20000); await wait(1500); if (!front().includes(PKG + '/.MainActivity')) await tapText(/^(add|done|select|open)/i, 8000); return !!hit; };
    ok(await choose(), 'a picture already on the phone can be picked');
    let with2 = await inRoost() && await until(thumb, 20000);
    // Android sometimes doesn't hand the picture over; Roost says so and what to do, and that has to work
    if (!with2 && await page.evaluate(() => /Pick it again/.test((document.getElementById('coErr') || {}).textContent || ''))) { console.log('Android did not hand the picture over; picked again, as Roost says'); shot('y-P7-again');
      await tap('[data-co="shot"]'); await until(() => nodes().some(k => /^camera$/i.test(k.text)), 20000); await wait(800); await tapText(/^(files|media picker|photo picker|photos|gallery)$/i, 10000); await wait(3000); await choose(); with2 = await inRoost() && await until(thumb, 20000); } if (!with2) { shot('y-P7-none'); console.log('no photo:', JSON.stringify(await page.evaluate(() => ({ err: (document.getElementById('coErr') || {}).textContent, shot: (document.getElementById('coShot') || {}).textContent, photo: !!(typeof CO !== "undefined" && CO && CO.photo) })))); } ok(with2, 'and is with the cost'); await tap('#coForm .td-save'); await gone('#coBg'); const two = await newest(); ok(two.f && two.f !== one.f && two.a === 24.5, 'saved in place of the first'); await wait(900); shot('y-P8-changed');
    ok(await until(() => desk.receipts().includes(two.f + '.jpg'), 60000), 'and the desktop gets it by itself');
    // nothing typed: the receipt itself says the place, the total, the day and the kind, read here on the phone
    await page.evaluate(() => coOpen({})); await wait(900); await tap('[data-co="shot"]'); await until(() => nodes().some(k => /^camera$/i.test(k.text)), 20000); await wait(800); await tapText(/^(files|media picker|photo picker|photos|gallery)$/i, 10000); await wait(3000);
    await tapText(/receipt-demo|^photo taken on|^media item/i, 20000); await wait(1500); if (!front().includes(PKG + '/.MainActivity')) await tapText(/^(add|done|select|open)/i, 8000); await inRoost(); await until(thumb, 20000);
    const began = Date.now(); await until(() => page.evaluate(() => !!CO && !!CO.photo && !CO.photo.making && !CO.photo.reading), 120000);
    const read = await page.evaluate(() => [...['coIn', 'coNum', 'coKind', 'coDate'].map(i => document.getElementById(i).value), document.querySelector('#coShot span').textContent]); await wait(500); shot('y-P9-read');
    ok(read.join('|') === [...paper.says, day, 'Read from the photo. Is it right?'].join('|'), `the receipt fills in the cost by itself (${read.join(', ')}; ${Math.round((Date.now() - began) / 1000)} s)`);
    await tap('#coForm .td-save'); await gone('#coBg'); ok(await page.evaluate(() => { return coData().items.some(x => x.a === 32.54 && x.f); }), 'and is logged with its photo'); sh(`rm -f ${pic}`); }
  // Photos of two 1099s on the Year-end page, picked together: each amount lands on its carrier's line, checked against the statements
  { const form = require('./form-photo.js'), pics = ['a', 'b'].map(x => `/sdcard/Pictures/form-${x}.jpg`), SUMS = [['4,321.09', '4321.09'], ['1,234.56', '1234.56']]; await page.evaluate(() => openYearEnd()); await wait(900);
    const [keys, year] = await page.evaluate(() => [necRows().map(r => r.dataset.key).filter(k => k !== YE_ALL && k.length > 4).slice(0, 2), necShown()]); sh('mkdir -p /sdcard/Pictures');
    for (const [i, key] of keys.entries()) { const file = path.join(OUT, `form-${i}.jpg`); fs.writeFileSync(file, Buffer.from((await page.evaluate(form.draw, [key.toUpperCase() + ' INSURANCE COMPANY', SUMS[i][0], year])).split(',')[1], 'base64')); adb('push', file, pics[i]); sh(`content call --uri content://media --method scan_file --arg ${pics[i]}`); } await wait(2500);
    await page.evaluate(() => document.getElementById('necBox').scrollIntoView({ block: 'center' })); await wait(700); shot('y-N1-before'); await tap('[data-co="necshot"]'); ok(await until(() => nodes().some(k => /^camera$/i.test(k.text)), 20000), 'Photo of a 1099 offers the camera and the pictures'); await wait(800);
    await tapText(/^(files|media picker|photo picker|photos|gallery)$/i, 10000); await wait(3000); const shown = await until(() => { const l = nodes().filter(k => /form-[ab]|^photo taken on|^media item/i.test(k.text)); return l.length > 1 && l; }, 20000) || [];
    for (const k of shown.slice(0, 2)) { sh(`input tap ${k.x} ${k.y}`); await wait(900); } shot('y-N2-pictures'); await tapText(/^(add|done|select|open)\b/i, 8000); await inRoost();
    const began = Date.now(); await until(() => page.evaluate(() => !!_nec && !_nec.busy), 240000); const got = await page.evaluate(ks => [ks.map(k => necRows().find(r => r.dataset.key === k).querySelector('input').value), ks.map(k => (load1099()[necShown()] || {})[k]), document.getElementById('necSays').innerText.replace(/\s+/g, ' ')], keys); await wait(500); shot('y-N3-read');
    ok(keys.length === 2 && SUMS.every(([, v], i) => got[0][i] === v && got[1][i] === Number(v)), `both forms' amounts are on the lines of ${keys.join(' and ')} (${got.join(' | ')}; ${Math.round((Date.now() - began) / 1000)} s)`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'and the page fits');
    if (await page.evaluate(() => !!document.querySelector('[data-co="necundo"]'))) { await tap('[data-co="necundo"]'); await wait(500); } ok(await page.evaluate(ks => ks.every(k => necRows().find(r => r.dataset.key === k).querySelector('input').value === ''), keys), 'Undo takes them off'); sh(`rm -f ${pics.join(' ')}`); }
  // the bank's own file, from the phone's Downloads: ticked by place, and what isn't ticked stays on the phone
  { const f = path.join(OUT, 'bank-demo.csv'), at = '/sdcard/Download/bank-demo.csv', d = k => page.evaluate(n => { const x = new Date(Date.parse(isoToday() + 'T00:00:00Z') - n * 864e5).toISOString(); return `${x.slice(5, 7)}/${x.slice(8, 10)}/${x.slice(0, 4)}`; }, k), had = await page.evaluate(() => coData().items.length);
    fs.writeFileSync(f, `Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n${await d(2)},,Payment Thank You-Mobile,,Payment,400.00,\n${await d(3)},,ZOOM.US 888-799-9666,Services,Sale,-29.99,\n${await d(33)},,ZOOM.US 888-799-9666,Services,Sale,-29.99,\n${await d(4)},,GROCERY BARN 0123 DENVER CO,Groceries,Sale,-61.20,\n`); sh('mkdir -p /sdcard/Download'); adb('push', f, at); sh(`content call --uri content://media --method scan_file --arg ${at}`);
    await page.evaluate(() => { gotoView('expenses'); document.querySelector('#coBox [data-bk="file"]').scrollIntoView({ block: 'center' }); }); await wait(900); await tap('#coBox [data-bk="file"]'); await wait(3000); shot('y-B1-files'); console.log('files:', words().slice(0, 24).join(' | '));
    ok(await tapText(/bank-demo/i, 20000) && await inRoost() && await until(() => page.evaluate(() => !!document.getElementById('bkList')), 20000), "the bank's file is picked on the phone"); await wait(900); shot('y-B2-list');
    ok(await page.evaluate(() => { const r = document.querySelector('#bkBg .td-card').getBoundingClientRect(), b = document.getElementById('bkSave').getBoundingClientRect(); return r.top >= 0 && b.bottom <= innerHeight && document.querySelectorAll('#bkList .bk-row').length === 2 && /3 charges at 2 places/.test(document.getElementById('bkForm').textContent); }), 'its charges by place, and the button in sight');
    await page.evaluate(() => { const i = BK.p.list.findIndex(g => g.name === 'Zoom'); document.querySelectorAll('#bkList .bk-tick')[i].id = 'qaZoom'; }); await tap('#qaZoom'); await wait(400); ok(await page.evaluate(() => document.getElementById('bkSave').textContent === 'Log 2 costs, $59.98'), 'ticked'); shot('y-B3-ticked'); await tap('#bkSave'); await gone('#bkBg');
    ok(await page.evaluate(n => coData().items.length === n + 2 && !coData().items.some(x => /Grocery/.test(x.t)), had), 'and only what was ticked is logged'); sh(`rm -f ${at}`); }
  // did the pay arrive: this book's own last paychecks as the bank would list them, one of them left out
  { const f = path.join(OUT, 'pay-demo.csv'), at = '/sdcard/Download/pay-demo.csv', last = await page.evaluate(() => bkChecks().slice(-4)), us = (x, k) => { const t = new Date(Date.parse(x + 'T00:00:00Z') + k * 864e5).toISOString(); return `${t.slice(5, 7)}/${t.slice(8, 10)}/${t.slice(0, 4)}`; };
    fs.writeFileSync(f, `Date,Description,Amount\n${us(last[0].d, 0)},GROCERY BARN,-5.00\n${last.filter((x, i) => i !== 1).map(x => `${us(x.d, 3)},SAMPLE FMO DES:COMMISSION ID:1,${x.a.toFixed(2)}`).join('\n')}\n${us(last[3].d, 20)},GROCERY BARN,-5.00\n`); adb('push', f, at); sh(`content call --uri content://media --method scan_file --arg ${at}`);
    await page.evaluate(() => { gotoView('month'); document.querySelector('#view-month [data-bk="payfile"]').scrollIntoView({ block: 'center' }); }); await wait(900); shot('y-B4-month'); await tap('#view-month [data-bk="payfile"]'); await wait(3000);
    ok(await tapText(/pay-demo/i, 20000) && await inRoost() && await until(() => page.evaluate(() => !!document.getElementById('bkTitle')), 20000), 'the list of deposits is picked'); await wait(900); shot('y-B5-pay');
    const t = await page.evaluate(() => document.getElementById('bkForm').innerText.replace(/\s+/g, ' ')); ok(t.includes('$' + last[1].a.toLocaleString('en-US', { minimumFractionDigits: 2 }) + ' isn’t there'), `the paycheck that never came is named (${t.slice(0, 160)})`); await tap('#bkBg .td-save'); await gone('#bkBg'); sh(`rm -f ${at}`); }
  // the room at home, typed with the phone's keyboard
  await page.evaluate(() => { gotoView('yearend'); EXP_YEAR = _coYe.year; gotoView('expenses'); coDraw(); document.getElementById('coHome').scrollIntoView({ block: 'center' }); }); await wait(900); await tap('#coHome'); ok(await until(keyboard, 8000), 'the keyboard opens for the room at home'); await type('150'); await wait(500); shot('y-H1-home');
  ok(await page.evaluate(() => { const r = document.getElementById('coHome').getBoundingClientRect(), v = window.visualViewport; return r.top >= 0 && r.bottom <= (v ? v.height : innerHeight); }), 'its field stays above the keyboard'); sh('input keyevent 4'); await wait(700); await page.evaluate(() => document.activeElement.blur());
  ok(await until(() => page.evaluate(() => /\$750\.00 off your/.test(document.querySelector('.co-home').textContent)), 9000), '150 square feet take $750 off the profit'); shot('y-H2-home');
  // tax time: the year on the lines of Schedule C, and the ZIP saved to the phone's Downloads
  await page.evaluate(() => { gotoView('yearend'); document.getElementById('coSch').scrollIntoView({ block: 'start' }); window.scrollBy(0, -110); }); await wait(900); shot('y-Z1-schedule-c');
  ok(await page.evaluate(() => { const c = document.getElementById('coSch'), end = c.getBoundingClientRect().right - parseFloat(getComputedStyle(c).paddingRight) + 1; return [...c.querySelectorAll('table,td,p,button')].every(e => e.getBoundingClientRect().right <= end); }), 'the lines of Schedule C stay inside their card');
  { const [year, net] = await page.evaluate(() => { document.querySelector('#coSch .co-pack').scrollIntoView({ block: 'center' }); return [_coYe.year, fmt(coSchData(_coYe).net)]; }), at = `/sdcard/Download/tax-${year}.zip`, got = path.join(OUT, 'tax.zip'); sh(`rm -f ${at}`); await wait(900); shot('y-Z2-pack'); await tap('#coSch [data-co="pack"]');
    const saved = await until(async () => /tax-/.test(sh(`ls ${at} 2>/dev/null || true`)) && page.evaluate(() => !document.querySelector('#coSch .co-pack').disabled), 30000); ok(saved, 'the ZIP for the tax preparer is saved in Downloads'); await wait(600); shot('y-Z3-saved');
    if (saved) { adb('pull', at, got); const b = fs.readFileSync(got).toString('utf8'); ok(b.includes(`1 Summary ${year}.html`) && b.includes(`2 Income ${year}.csv`) && b.includes(net), `the summary and the income are in it, net profit ${net}`); fs.unlinkSync(got); sh(`rm -f ${at}`); } }
  await page.evaluate(() => { gotoView('taxes'); document.getElementById('taxFigures').scrollIntoView({ block: 'center' }); }); await wait(900); shot('y-T-taxes');
  { const t = await page.evaluate(() => [Number(document.getElementById('taxYear').value), document.getElementById('taxFigures').innerText]); ok(t[1].startsWith(`Figures are the IRS's own for ${t[0]}: `), `the taxes are worked out with their own year's figures (${t[1].slice(0, 60)})`); }
  // Taxes opens on what to pay; the form under it is one line, and a tap opens it
  await page.evaluate(() => { gotoView('taxes'); window.scrollTo(0, 0); }); await wait(900); shot('y-T2-taxes-top');
  { const t = await page.evaluate(() => { const b = document.getElementById('taxEstNext').getBoundingClientRect(); return { top: b.top, H: innerHeight, line: document.getElementById('taxInSum').innerText, form: document.getElementById('taxIncome').checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) && document.getElementById('taxIn').open }; });
    ok(t.top < t.H * 0.6 && / income · .* state tax$/.test(t.line) && !t.form, `Taxes opens on what to pay, the form is one line (${JSON.stringify(t)})`);
    await page.evaluate(() => document.getElementById('taxIn').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -140)); await wait(600); await tap('#taxIn>summary'); ok(await until(() => page.evaluate(() => document.getElementById('taxIn').open && document.getElementById('taxIncome').getBoundingClientRect().height > 30), 6000), 'a tap opens the form'); shot('y-T3-taxes-form'); }
  // every page as this phone draws it: nothing wider than the screen, no heading with empty space under it
  { const bad = await page.evaluate(async () => { const out = [];
      for (const v of [...document.querySelectorAll('section.view')].map(x => x.id.slice(5)).filter(v => v !== 'client')) {
        gotoView(v); await new Promise(r => setTimeout(r, 150));
        const el = document.getElementById('view-' + v); if (document.documentElement.scrollWidth > innerWidth + 1) out.push(v + ': wider than the screen');
        for (const e of el.querySelectorAll('h2,h3,h4,p.hint')) { const b = e.getBoundingClientRect(); if (!b.height || !e.textContent.trim()) continue;
          const r = document.createRange(), c = getComputedStyle(e); r.selectNodeContents(e);
          if (b.height - r.getBoundingClientRect().height - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) > 40) out.push(v + ': empty space under "' + e.textContent.trim().slice(0, 30) + '"'); }
      } return out; });
    ok(!bad.length, 'every page fits the phone, with no gap under a heading ' + bad.slice(0, 5).join('; '));
    await page.evaluate(() => { gotoView('goals'); document.getElementById('goalBreakdown').scrollIntoView({ block: 'start' }); }); await wait(900); shot('y-U-goals'); }
  // A commission statement shared from another app: in the book here at once, on the desktop when it answers. The desktop is
  // out of reach at first, and Roost is closed: the way it is when a mail comes in on the road.
  { const { FIXTURES, fixturePdf } = require(path.join(ROOT, 'test', 'fixtures', 'statements.js')), f = path.join(__dirname, 'mail-statement.pdf'); fs.writeFileSync(f, fixturePdf(FIXTURES[0]));
    adb('push', f, '/sdcard/Download/mail-statement.pdf'); fs.rmSync(f); sh('content call --uri content://media --method scan_file --arg /sdcard/Download/mail-statement.pdf'); await wait(2500);
    const id = (sh(`content query --uri content://media/external/file --projection _id --where "_display_name='mail-statement.pdf'"`).match(/_id=(\d+)/) || [])[1];
    ok(sh(`cmd package query-activities --brief -a android.intent.action.SEND -t application/pdf`).includes(PKG) && sh(`cmd package query-activities --brief -a android.intent.action.VIEW -d content://x/y -t application/pdf`).includes(PKG), 'Roost is among the apps a PDF can be shared to, and opened with');
    const had = await page.evaluate(() => RM.recs.length), at = desk.pdfs(); desk.line(false); sh(`am force-stop ${PKG}`); await wait(1500);
    // adb can hand over the right to read a file only with "Open with"; the Share button is pressed for real below
    sh(`am start -W -n ${PKG}/.MainActivity -a android.intent.action.VIEW -d content://media/external/file/${id} -t application/pdf --grant-read-uri-permission`);
    await inRoost(); await again(new Error('Target closed')); await ready(() => window.RM && RM.recs && document.querySelector('#uploadResults .ur.ok, #uploadResults .ur.dup'));
    await wait(1500); await calm(); shot('y-A-statement'); const said = await page.evaluate(() => document.getElementById('uploadResults').innerText.replace(/\s+/g, ' '));
    ok(/mail-statement\.pdf Saved/.test(said), `the shared statement is read (${said})`); ok(await page.evaluate(() => RM.recs.length) === had + 1, 'and in the book on the phone');
    ok(await until(() => page.evaluate(() => RoostAndroid.waitingStatements() === 1 && RoostSource.waiting === true), 30000) && desk.pdfs() === at, 'with the desktop out of reach it waits, and the page says so');
    desk.line(true); await page.evaluate(() => { closeUpload(); RM.sendStatements(); });
    ok(await until(() => page.evaluate(() => RoostAndroid.waitingStatements() === 0), 60000) && desk.pdfs() === at + 1, 'then the desktop has filed it, once'); await wait(800); shot('y-B-desktop-has-it');
    // Android puts the apps used most in the sheet's first row, Print among them after the print check: Roost may be further down
    const toRoost = async () => { const pick = ms => tapText(/^Roost$/, ms); if (await pick(6000)) return true; const z = screen();
      for (let i = 0; i < 4; i++) { sh(`input swipe ${z.w >> 1} ${Math.round(z.h * 0.8)} ${z.w >> 1} ${Math.round(z.h * 0.35)} 500`); if (await pick(4000)) return true; } return false; };
    // the Share button of another app: Android's own Files, with Roost open behind it
    fs.writeFileSync(f, fixturePdf(FIXTURES[1])); adb('push', f, '/sdcard/Download/second-statement.pdf'); fs.rmSync(f); sh('content call --uri content://media --method scan_file --arg /sdcard/Download/second-statement.pdf');
    sh('am start -W -a android.intent.action.VIEW_DOWNLOADS'); const row = await until(() => nodes().find(k => /^second-statement/.test(k.text)), 30000); shot('y-C-files');
    if (row) sh(`input swipe ${row.x} ${row.y} ${row.x} ${row.y} 1200`); await wait(1500); await tapText(/^share$/i, 15000); await wait(3000); shot('y-D-share');
    ok(row && await toRoost() && await inRoost(), 'Roost stands in Android\'s Share menu');
    ok(await until(() => page.evaluate(() => /second-statement\.pdf Saved/.test(document.getElementById('uploadResults').innerText.replace(/\s+/g, ' '))), 60000) && await page.evaluate(() => RM.recs.length) === had + 2, `a PDF shared from there is in the book (${await page.evaluate(() => document.getElementById('uploadResults').innerText.replace(/\s+/g, ' '))})`);
    ok((sh('dumpsys activity activities').match(new RegExp(`Hist +#\\d+: ActivityRecord\\{[^}]*${PKG}/\\.MainActivity`, 'g')) || []).length === 1, 'and there is still one Roost, not a second one inside Files'); await wait(800); shot('y-E-shared');
    await page.evaluate(() => { closeUpload(); });
    // a receipt shared the same way: a PDF that is no statement is one tap from its cost, a picture opens a new cost at once
    const { makePdf } = require(path.join(ROOT, 'test', 'fixtures', 'statements.js')), paper = require('./receipt-photo.js'), day = await page.evaluate(() => new Date(Date.parse(isoToday() + 'T00:00:00Z') - 4 * 864e5).toISOString().slice(0, 10)), us = day.replace(/^(\d+)-(\d+)-(\d+)$/, '$2/$3/$1');
    const bill = [['Invoice', ''], ['Dialer Demo Inc.', 'Bill to'], ['100 Test Street', 'Pat Sample'], ['Date paid', us], ['Power Dialer', '$89.00'], ['Subtotal', '$89.00'], ['Total', '$89.00'], ['Amount paid', '$89.00']].flatMap(([a, b], i) => [{ t: a, x: 60, y: 720 - i * 24, size: 12 }, ...(b ? [{ t: b, x: 420, y: 720 - i * 24, size: 12 }] : [])]);
    const share = async (name, bytes, pic) => { const l = path.join(__dirname, name), at = '/sdcard/Download/' + name; fs.writeFileSync(l, bytes); adb('push', l, at); fs.rmSync(l); sh(`content call --uri content://media --method scan_file --arg ${at}`); await wait(1500);
      for (const f of ['com.google.android.documentsui', 'com.android.documentsui']) sh(`am force-stop ${f}`);   // Files keeps what was picked before, and would share it again with this one
      sh('am start -W -a android.intent.action.VIEW_DOWNLOADS'); const e = await until(() => nodes().find(k => k.text.startsWith(name.split('.')[0])), 30000); if (e) sh(`input swipe ${e.x} ${e.y} ${e.x} ${e.y} 1200`); await wait(1500); await tapText(/^share$/i, 15000); await wait(3000); shot('y-F-share-' + (pic ? 'picture' : name.split('.')[1]));
      return !!e && await toRoost() && await inRoost(); };
    const filled = async () => { await until(() => page.evaluate(() => !!CO && !!CO.photo && !CO.photo.making && !CO.photo.reading), 120000); return page.evaluate(() => [...['coIn', 'coNum', 'coDate'].map(i => document.getElementById(i).value), document.querySelector('#coShot span').textContent].join('|')); };
    ok(await share('mailed-invoice.pdf', makePdf([bill], { width: 612, height: 792 })), 'a receipt\'s PDF is shared to Roost'); ok(await until(() => page.evaluate(() => !!document.querySelector('#uploadResults .ur.err .btn')), 60000), 'it is no statement, and offered as a cost'); await wait(700); shot('y-F1-offered');
    await tap('#uploadResults .ur.err .btn'); let said2 = await filled(); await wait(700); shot('y-F2-pdf-read'); ok(said2 === `Dialer Demo|89|${day}|Read from the PDF. Is it right?`, `one tap, and its cost is filled in (${said2})`);
    await tap('#coForm .td-save'); await gone('#coBg'); ok(await page.evaluate(() => coData().items.some(x => x.t === 'Dialer Demo' && x.a === 89 && x.f)), 'logged with the page as its picture'); await page.evaluate(() => coOpen({ id: coData().items.find(x => x.t === 'Dialer Demo').id })); await until(() => page.evaluate(() => { const i = document.querySelector('#coShot img'); return !!i && i.naturalWidth > 0; }), 20000); if (keyboard()) { sh('input keyevent 111'); await wait(700); } await tap('#coShot .co-thumb'); await wait(900); shot('y-F3-pdf-look'); await tap('[data-co="lookoff"]'); await page.evaluate(() => coClose());
    ok(await share('shared-receipt.jpg', Buffer.from((await page.evaluate(paper.draw, us)).split(',')[1], 'base64'), true), 'a picture of a receipt is shared to Roost'); said2 = await filled(); await wait(700); shot('y-F4-picture-read');
    ok(said2 === [paper.says[0], paper.says[1], day, 'Read from the photo. Is it right?'].join('|'), `a new cost opens with it, filled in (${said2})`); ok(await page.evaluate(() => !RoostAndroid.hasPicture() && !RoostAndroid.takePicture()), 'and the picture is handed over once'); await page.evaluate(() => coClose());
    // leads: a list shared from Files, a message shared as words; checked, added, called one after the other
    const leads = async k => { await until(() => page.evaluate(k => document.querySelectorAll('.ld-row').length === k, k), 40000); return page.evaluate(() => [document.querySelector('.view.active').id, ...[...document.querySelectorAll('.ld-row')].map(r => `${r.querySelector('.ld-on').checked ? '+' : '-'}${r.querySelector('.ld-name').value} ${r.querySelector('.ld-tel').value}`)].join('|')); };
    ok(await share('new-leads.csv', Buffer.from('Name,Phone,Notes\r\nZadie Newlead,3035550181,Call after lunch\r\nOmar Newlead,(303) 555-0182,\r\n')), 'a list of leads is shared to Roost'); let who = await leads(2); await wait(900); shot('y-L1-leads');
    ok(who === 'view-prospects|+Zadie Newlead (303) 555-0181|+Omar Newlead (303) 555-0182', `both are on Prospects to check (${who})`); await page.evaluate(() => document.getElementById('ldAdd').scrollIntoView({ block: 'center' })); await wait(500); await tap('#ldAdd');
    ok(await until(() => page.evaluate(() => (pqData().people || []).length === 2 && document.getElementById('pqLeadCard').hidden), 20000), 'one tap adds them'); await wait(700); shot('y-L2-prospects');
    sh(`am start -W -n ${PKG}/.MainActivity -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "'Hi, my name is Ella Newlead, call me at 303-555-0183. Zadie Newlead 303-555-0181 told me about you'"`); who = await leads(1); ok(/^view-prospects\|\+Ella Newlead \(303\) 555-0183/.test(who), `a message is read too (${who})`);
    ok(await page.evaluate(() => !RoostAndroid.hasWords() && !RoostAndroid.takeWords()), 'and handed over once'); await page.evaluate(() => { ldClose(); document.querySelector('#view-prospects .cm-start').scrollIntoView({ block: 'center' }); }); await wait(500);
    await tap('#view-prospects .cm-start'); await until(() => page.evaluate(() => !!document.querySelector('.cm-card')), 10000); await wait(600); shot('y-L3-call');
    ok(await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-out')], l = b[b.length - 1].getBoundingClientRect(); return b.length === 8 && l.bottom <= innerHeight && document.querySelector('.cm-call').href.startsWith('tel:+1303555'); }), 'Call mode calls them, with every answer in reach'); await tap('[data-out="noanswer"]');
    ok(await until(() => page.evaluate(() => pqData().people.filter(p => p.tries === 1 && p.in_days === 1).length === 1), 20000), 'no answer: tomorrow'); await page.evaluate(() => cmClose());
    const list = path.join(OUT, 'pick-leads.csv'), spot = '/sdcard/Download/pick-leads.csv'; fs.writeFileSync(list, 'Name,Phone\r\nIvy Newlead,3035550184\r\n'); sh('mkdir -p /sdcard/Download'); adb('push', list, spot); sh(`content call --uri content://media --method scan_file --arg ${spot}`);
    await page.evaluate(() => { ldOpen(''); document.querySelector('[data-ld="file"]').scrollIntoView({ block: 'center' }); }); await wait(700); await tap('[data-ld="file"]'); await wait(3000); shot('y-L4-files');
    ok(await tapText(/pick-leads/i, 20000) && await inRoost(), 'a list is picked from the phone\'s files'); who = await leads(1); ok(who === 'view-prospects|+Ivy Newlead (303) 555-0184', `and read (${who})`); sh(`rm -f ${spot}`);
    await page.evaluate(async () => { ldClose(); await pqPost({ action: 'delete', ids: pqData().people.map(p => p.id) }, ''); });
    // a company's own commission list, shared the same way and then picked from the phone's files as a spreadsheet: looked over, then in the book
    const filed = desk.pdfs(), books = await page.evaluate(() => RM.recs.length), opens = () => until(() => page.evaluate(() => !!document.getElementById('slAdd')), 40000), sums = () => page.evaluate(() => document.querySelector('.sl-sum').innerText.replace(/\s+/g, ' '));
    ok(await share('humana-list.csv', Buffer.from('Humana\r\nMember Name,Policy Number,Plan,Paid Date,Type,Commission Amount\r\n"SAMPLE, JANE",H901,Humana Gold Plus HMO,12/18/2026,Renewal,28.92\r\n"DEMO, KATE",H902,Humana Gold Plus HMO,12/18/2026,Renewal,12.08\r\n')), 'a company\'s commission list is shared to Roost'); ok(await opens(), 'it opens as a statement, not as leads'); await wait(900); shot('y-S1-list');
    ok(await sums() === '$41.00 2 lines, paid Dec 18, 2026', `and says what it adds up to (${await sums()})`); await page.evaluate(() => document.getElementById('slAdd').scrollIntoView({ block: 'center' })); await wait(500); await tap('#slAdd');
    ok(await until(() => page.evaluate(n => RM.recs.length === n + 1 && DATA.policies.some(p => p.policy === 'H901' && p.total === 28.92), books), 30000), 'one tap adds it, each dollar with its client'); await wait(700); shot('y-S2-added');
    const xl = path.join(OUT, 'devoted-list.xlsx'), put = '/sdcard/Download/devoted-list.xlsx'; fs.writeFileSync(xl, Buffer.from(require('../test/sheetread.test.js').book({ January: [['Devoted Health'], ['Member Name', 'Policy Number', 'Plan Type', 'Payment Date', 'Commission Type', 'Commission'], ['Jane Sample', 'D100', 'HMO', 46374, 'Renewal', 30.5]] }))); adb('push', xl, put); sh(`content call --uri content://media --method scan_file --arg ${put}`);
    await page.evaluate(() => document.querySelector('.dz-link').scrollIntoView({ block: 'center' })); await wait(700); await tap('.dz-link'); await wait(3000); shot('y-S3-files'); ok(await tapText(/devoted-list/i, 20000) && await inRoost() && await opens(), 'a spreadsheet is picked from the phone\'s files');
    ok(await sums() === '$30.50 1 line, paid Dec 18, 2026', `and read (${await sums()})`); await page.evaluate(() => document.getElementById('slAdd').scrollIntoView({ block: 'center' })); await wait(500); await tap('#slAdd'); ok(await until(() => page.evaluate(n => RM.recs.length === n + 2, books), 30000), 'and added'); ok(await until(() => desk.pdfs() === filed + 2, 60000), 'the desktop files both'); await page.evaluate(() => closeUpload()); sh(`rm -f ${put}`);
    // a statement from a company nobody taught Roost: shared as a PDF, then photographed on paper and picked from the phone's pictures
    const paperOf = require('./statement-photo.js'), held = await page.evaluate(() => RM.recs.length);
    ok(await share('wellcare-statement.pdf', makePdf([paperOf.pdf()], { width: 612, height: 792 })), 'a company\'s own PDF statement is shared to Roost'); ok(await opens(), 'it is read on the phone and shown first'); await wait(900); shot('y-S4-pdf-statement');
    ok(await sums() === '$70.33 4 lines, paid Dec 11, 2026' && await page.evaluate(() => !!document.querySelector('.sl-good')), `and comes to the statement's own total (${await sums()})`); await page.evaluate(() => document.getElementById('slAdd').scrollIntoView({ block: 'center' })); await wait(500); await tap('#slAdd'); ok(await until(() => page.evaluate(n => RM.recs.length === n + 1, held), 30000), 'and added');
    const shotOf = path.join(OUT, 'paper-statement.jpg'), lies = '/sdcard/Pictures/paper-statement.jpg'; fs.writeFileSync(shotOf, Buffer.from((await page.evaluate(paperOf.draw, paperOf.of)).split(',')[1], 'base64')); adb('push', shotOf, lies); sh(`content call --uri content://media --method scan_file --arg ${lies}`); await wait(1500);
    await page.evaluate(() => { openUpload(); document.querySelector('.dz-shot').scrollIntoView({ block: 'center' }); }); await wait(700); shot('y-S5-two-buttons'); await tap('.dz-shot'); await until(() => nodes().some(k => /^(camera|files|media picker|photo picker|photos|gallery)$/i.test(k.text)) || nodes().some(k => /paper-statement|^photo taken on/i.test(k.text)), 20000); await wait(800); shot('y-S6-choose'); await tapText(/^(files|media picker|photo picker|photos|gallery)$/i, 6000); await wait(3000);
    const got = await tapText(/paper-statement|^photo taken on|^media item/i, 20000); await wait(1500); if (!front().includes(PKG + '/.MainActivity')) await tapText(/^(add|done|select|open)/i, 8000); const t0 = Date.now();
    ok(got && await inRoost() && await until(() => page.evaluate(() => !!document.getElementById('slAdd')), 90000), `a paper statement is read from its photo (${Math.round((Date.now() - t0) / 1000)} s)`); await wait(900); shot('y-S7-photo-statement'); ok(/^\$70\.33 4 lines, paid Jan 8, 2027/.test(await sums()), `every amount on it (${await sums()})`);
    await tap('.sl-chg'); await wait(900); shot('y-S8-line-open'); ok(await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return document.activeElement.id === 'slEdAmt' && r.top > 0 && r.bottom < (window.visualViewport ? visualViewport.height : innerHeight); }), 'a line opens at its amount, above the keyboard'); if (keyboard()) { sh('input keyevent 111'); await wait(700); } await page.evaluate(() => { slClose(0); closeUpload(); }); sh(`rm -f ${lies}`); }
  // a client moved: the days that count and the to-dos, from their page; the box fits between the bars, its button stays in reach, and the to-dos are saved on the phone
  { const due = () => page.evaluate(() => (tdData().items || []).map(x => x.id)), had = await due(); await page.evaluate(() => openClient(DATA.clients.list[0].client, null, null)); await wait(900); await tap('#cliMore'); await wait(500); await tap('.cli-bar [data-hp="open"]'); await wait(900); shot('y-H1-what-happened');
    ok(await page.evaluate(() => { const r = [...document.querySelectorAll('.hp-pick')].map(e => e.getBoundingClientRect()); return r.length === Happened.EVENTS.length && r.every(x => x.height >= 44 && x.left >= 0 && x.right <= innerWidth); }), 'everything that can happen to a client is there to tap');
    await tap('.hp-pick[data-k="moved"]'); await wait(900); shot('y-H2-moved'); const fits = await page.evaluate(() => { const c = document.querySelector('.hp-card').getBoundingClientRect(); document.getElementById('hpSave').scrollIntoView({ block: 'end' }); const s = document.getElementById('hpSave').getBoundingClientRect(); return [c.top >= 0, c.bottom <= innerHeight + 1, s.bottom <= innerHeight + 1, document.querySelector('.hp-card').scrollWidth <= document.querySelector('.hp-card').clientWidth]; });
    ok(fits.every(Boolean), `the days and the steps fit the screen (${fits})`); const n = await page.evaluate(() => hpPlan().todo.length); await wait(400); await tap('#hpSave'); ok(await until(() => page.evaluate(() => !document.getElementById('hpBg')), 15000) && (await due()).length === had.length + n, `and its ${n} steps are to-dos on the phone`);
    const add = (await due()).filter(i => !had.includes(i)); await page.evaluate(ids => tdPost({ action: 'dropall', ids }, ''), add); ok(await until(async () => (await due()).length === had.length, 10000), 'and go again'); }
  // a carrier's own list of clients, picked from the phone's files on Carrier check: who it counts as yours and never paid you for
  { const mine = path.join(OUT, 'humana-clients.csv'), spot = '/sdcard/Download/humana-clients.csv'; fs.writeFileSync(mine, 'Humana Active Members\r\nFirst Name,Last Name,Humana ID,Plan Name,Effective Date,Status\r\nJane,Sample,H901,Humana Gold Plus HMO,01/01/2025,Active\r\nKate,Demo,H902,Humana Gold Plus HMO,01/01/2025,Active\r\nNora,Newfield,H909,Humana Gold Plus HMO,02/01/2026,Active\r\n'); adb('push', mine, spot); sh(`content call --uri content://media --method scan_file --arg ${spot}`);
    await page.evaluate(() => { gotoView('check'); document.querySelector('#bklCard .bkl-file').scrollIntoView({ block: 'center' }); }); await wait(900); await tap('#bklCard .bkl-file'); await wait(3000); shot('y-B1-files'); ok(await tapText(/humana-clients/i, 20000) && await inRoost(), 'a carrier\'s client list is picked from the phone\'s files');
    ok(await until(() => page.evaluate(() => !!(BKL && BKL.res && BKL.res.unpaid.map(x => x.name).join() === 'NEWFIELD, NORA')), 20000), `and says who was never paid for (${await page.evaluate(() => BKL && BKL.res && JSON.stringify([BKL.res.unpaid.length, BKL.res.fine]))})`); await page.evaluate(() => document.getElementById('bklCard').scrollIntoView({ block: 'start' })); await wait(700); shot('y-B2-found');
    await tap('#bklCard [data-bkl="close"]'); sh(`rm -f ${spot}`); }
  // Appointments: made from a prospect's row by typing one line, a text to confirm, a reminder an hour before with Roost off the screen, and how it went
  { const clock = m => sh(`date -d @$(($(date +%s) + ${m * 60})) '+%Y-%m-%d %H:%M'`).trim().split(' '), shade = () => sh('dumpsys notification --noredact').split('NotificationRecord(').filter(r => r.includes(`pkg=${PKG}`));
    await page.evaluate(async () => { await pqPost({ action: 'add', name: 'Zoe Sample', src: 'online', phone: '3035550185' }, ''); gotoView('prospects'); document.querySelector('[data-td="meeting"][data-pid]').scrollIntoView({ block: 'center' }); }); await wait(700);
    await tap('[data-td="meeting"][data-pid]'); await until(() => page.evaluate(() => !!document.getElementById('tdIn')), 10000); await tap('#tdIn'); await type('tomorrow 9:30am at Blue Spruce Cafe'); await wait(1500); shot('y-A1-box');
    ok(await until(() => page.evaluate(() => [document.getElementById('tdTime').value, document.getElementById('tdHow').value, document.getElementById('tdWhere').value].join('|') === '09:30|place|Blue Spruce Cafe'), 10000), 'an appointment is read as it is typed on the phone\'s keyboard'); if (keyboard()) { sh('input keyevent 111'); await wait(900); } await tap('.td-save');
    ok(await until(() => page.evaluate(() => (document.getElementById('mtMsg') || { textContent: '' }).textContent === 'Hi Zoe, this is to confirm our appointment tomorrow at 9:30 AM at Blue Spruce Cafe. Does that still work for you?'), 20000), 'the text to confirm it is ready'); await wait(700); shot('y-A2-sheet');
    let bar = await at('#mtBg .td-card'); ok(bar && bar.top >= 0 && bar.bottom <= bar.H, 'its sheet is clear of the bars'); await tap('[data-mt="sent"]'); ok(await until(() => !front().includes(PKG), 15000), 'a tap opens the phone\'s messages'); await wait(1500); shot('y-A3-messages'); await back();
    ok(await until(() => page.evaluate(() => /Texted today/.test(document.getElementById('mtBg').textContent)), 15000), 'and the day it was texted is kept');
    const [d, h] = clock(63); await page.evaluate(async ([d, h]) => { mtClose(); await tdPost({ action: 'edit', id: tdData().items.find(x => x.pid).id, date: d, time: h }, ''); }, [d, h]); await wait(1500); await home();
    ok(await until(() => shade().some(r => /: Appointment with Zoe Sample/.test(r)), 270000), 'an hour before, the phone reminds of it'); const note = shade().find(r => /Appointment with Zoe/.test(r)) || ''; ok(/"Call"/.test(note), 'with Call for a prospect too');
    sh('cmd statusbar expand-notifications'); await wait(2500); shot('y-A4-shade'); ok(await tapText(/: Appointment with Zoe Sample$/, 10000) && await inRoost(), 'a tap opens Roost'); ok(await until(() => page.evaluate(() => (document.getElementById('mtTitle') || { textContent: '' }).textContent === 'Appointment with Zoe Sample'), 15000), 'at the appointment');
    await page.evaluate(async () => { mtClose(); const t = tdData().items.find(x => x.pid); await tdPost({ action: 'edit', id: t.id, date: isoToday(), time: '00:00' }, ''); gotoView('agenda'); }); await wait(900); await tap('#agAppts [data-ask="1"]'); await wait(700); shot('y-A5-how'); await tap('[data-out="noshow"]');
    ok(await until(() => page.evaluate(() => /^Hi Zoe, sorry we missed each other today/.test((document.getElementById('mtMsg') || { textContent: '' }).textContent) && pqData().people[0].step === 'Set a new time' && pqData().people[0].due), 20000), 'a no-show: the text for a new time, and the prospect is to be called'); await wait(700); shot('y-A6-missed');
    await tap('[data-mt="offer"]'); await wait(700); shot('y-A7-offer'); ok(await page.evaluate(() => document.querySelectorAll('.mt-times li').length === 3 && /^Hi Zoe, would one of these times work/.test(document.getElementById('mtMsg').textContent)), 'three free times to offer instead'); await tap('[data-mt="sent"]'); ok(await until(() => !front().includes(PKG), 15000), 'in the phone\'s messages'); await back();
    await tap('[data-mt="picked"]'); await wait(700); if (keyboard()) { sh('input keyevent 111'); await wait(900); } await tap('.td-save'); ok(await until(() => page.evaluate(() => { const t = tdData().items.find(x => x.pid); return !!t && !!t.appt && t.appt.sure && /They said yes/.test((document.getElementById('mtBg') || { textContent: '' }).textContent); }), 20000), 'a tap on the one they picked makes the appointment'); await wait(700); shot('y-A8-picked');
    // My card: filled in on the phone's keyboard, shown as a code, sent as a text, and the appointment's text says the name
    await page.evaluate(() => { mtClose(); gotoView('prospects'); }); await wait(700); await tap('#view-prospects [data-mc="open"]'); await tap('#mc-name'); await type('Pat Example'); await wait(900); await tap('#mc-phone'); await type('3035550142'); await wait(900); shot('y-K1-form');
    ok(await page.evaluate(() => document.getElementById('mc-name').value === 'Pat Example' && document.getElementById('mc-phone').value === '3035550142' && document.getElementById('mc-phone').getBoundingClientRect().bottom <= innerHeight), 'my card is filled in on the phone\'s keyboard, its box in sight');   // Save is tapped with the keyboard up: on the number keys Escape goes to the page, and closes the card
    await tap('#mcForm .td-save'); ok(await until(() => page.evaluate(() => !!document.querySelector('#mcCode svg path')), 20000), 'the code is drawn on the phone'); await wait(900); shot('y-K2-code'); bar = await at('#mcBg .td-card'); ok(bar && bar.top >= 0 && bar.bottom <= bar.H, 'my card is clear of the bars');
    await tap('#mcBg a.btn'); ok(await until(() => !front().includes(PKG), 15000), 'as a text it opens the phone\'s messages'); await back(); await page.evaluate(() => mcClose());
    ok(await page.evaluate(() => /^Hi Zoe, it’s Pat Example\. This is to confirm/.test(tdData().items.find(x => x.pid).appt.text)), 'and the text about an appointment says who it is from');
    // the words to say before Medicare plans, from two numbers typed there; and what money put into a retirement plan saves, by touch
    await page.evaluate(() => mcOpen('mw')); await wait(900); await tap('#mc-cos'); await type('5'); await wait(700); await tap('#mc-plans'); await type('32'); await wait(900); shot('y-W1-numbers'); await tap('#mcForm .td-save');
    ok(await until(() => page.evaluate(() => / 5 /.test(mwSay()) && / 32 /.test(mwSay())), 20000), 'what to say before Medicare plans has the numbers typed on the phone'); await wait(700); shot('y-W2-words'); await page.evaluate(() => mcClose());
    await page.evaluate(() => { gotoView('taxes'); const e = document.getElementById('taxIncome'); e.value = 139000; e.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#raCard .ra-sl').scrollIntoView({ block: 'center' }); }); await wait(1200); await tap('#raIn'); await wait(700); shot('y-R1-putaway');
    ok(await page.evaluate(() => Math.abs(RA.v / RA.plan.most - 0.5) < 0.1 && /less tax for 20\d\d\. Putting away \$/.test(document.getElementById('raBig').textContent)), 'the slider moves with a finger and says what it takes off the tax'); await page.evaluate(() => { const e = document.getElementById('taxIncome'); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    // what a source pays back: a cost typed on Prospects lands on its source by its own words
    await page.evaluate(() => gotoView('prospects')); await wait(1200); await tap('#spCard [data-co="new"]'); await until(() => page.evaluate(() => !!document.getElementById('coIn')), 10000); await tap('#coIn'); await type('Facebook ads 200'); await wait(1200); shot('y-S1-box'); ok(await page.evaluate(() => document.getElementById('coSrc').value === 'online' && !document.getElementById('coSrcL').hidden), 'a cost\'s words say which source it was for'); if (keyboard()) { sh('input keyevent 111'); await wait(900); }
    await tap('#coForm .td-save'); ok(await until(() => page.evaluate(() => /Website or online[\s\S]*1 came in[\s\S]*\$200 spent/.test((document.querySelector('.sp-row') || { innerText: '' }).innerText)), 20000), 'and its source shows what was spent and who came'); await page.evaluate(() => document.getElementById('spCard').scrollIntoView({ block: 'center' })); await wait(900); shot('y-S2-card');
    // Search answers about his own work, typed on the phone's keyboard
    await page.evaluate(() => openCmdk()); await tap('#cmdkInput'); await type('how much did i spend on marketing this year'); ok(await until(() => page.evaluate(() => { const c = document.querySelector('.ask-card'); return !!c && Number(c.querySelector('.ask-head').textContent.replace(/[$,]/g, '')) >= 200 && /Marketing/.test(c.innerText); }), 20000), 'Search says what was spent on marketing'); await wait(900); shot('y-S3-ask'); if (keyboard()) { sh('input keyevent 111'); await wait(600); } await page.evaluate(() => closeCmdk()); await wait(400);
    // What your calls come to: the calls made in Call mode above are counted, and a weekly goal typed on the phone's keyboard stands on the card
    await page.evaluate(() => { closeCmdk(); gotoView('goals'); cgDraw(); }); await wait(900); const calls = await page.evaluate(() => cgStats().week.made); ok(calls > 0, `Call mode's calls are counted (${calls})`);
    await tap('#callsCard [data-cm="goal"]'); await until(() => page.evaluate(() => !!document.getElementById('cgGoal')), 10000); await tap('#cgGoal'); await type('20'); await wait(1200); shot('y-C1-goal'); ok(await page.evaluate(() => document.getElementById('cgGoal').value === '20'), 'a goal is typed');
    await tap('[data-cm="goalsave"]'); ok(await until(() => page.evaluate(n => (document.querySelector('.cg-line b') || {}).textContent === `${n} of 20 calls this week, ${20 - n} to go`, calls), 20000), 'and the week stands against it'); await wait(900); shot('y-C2-calls');
    // Your year's story: page by page, the picture lands in Downloads, the phone on its side, and Back closes it
    { const year = await page.evaluate(() => { gotoView('welcome'); const y = DATA.series[0].year; ysOpen(y); return y; }); await wait(1200); shot('y-Y1-story'); const pages = await page.evaluate(() => YS.P.length), seen = [];
      for (let i = 1; i < pages; i++) { await tap('.ys [data-ys="next"]'); await wait(700); seen.push(await page.evaluate(() => { const b = document.getElementById('ysBg'), f = b.querySelector('.ys-foot').getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && f.bottom <= innerHeight + 1; })); if (i === 2) shot('y-Y2-pay'); }
      ok(pages >= 5 && seen.every(Boolean), `the year is told in ${pages} pages, each on one screen`); shot('y-Y3-end'); const at = `/sdcard/Download/my-${year}.png`, got = path.join(OUT, 'y-Y4-picture.png'); sh(`rm -f ${at}`); await tap('[data-ys="pic"]');
      ok(await until(() => /my-/.test(sh(`ls ${at} 2>/dev/null || true`)), 30000), 'the picture of the year is saved in Downloads'); await wait(1200); adb('pull', at, got); const b = fs.readFileSync(got); ok(b.readUInt32BE(16) === 1080 && b.readUInt32BE(20) === 1350, 'and it is whole'); sh(`rm -f ${at}`);
      sh('settings put system accelerometer_rotation 0'); sh('settings put system user_rotation 1'); ok(await until(() => page.evaluate(() => innerWidth > innerHeight && !!YS), 20000), 'turned sideways, the story is still open'); await wait(1200); shot('y-Y5-sideways');
      sh('input keyevent KEYCODE_BACK'); ok(await until(() => page.evaluate(() => !YS && document.querySelector('.view.active').id === 'view-welcome'), 8000) && front().includes(PKG), 'Back closes it, on the same page'); await wait(700); shot('y-Y6-home-sideways');
      const wide = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); ok(wide[0] <= wide[1], `sideways the page is no wider than the screen (${wide})`);
      sh('settings put system user_rotation 0'); await until(() => page.evaluate(() => innerWidth < innerHeight), 20000); await wait(900); }
    await page.evaluate(async () => { const c = coData().items.find(x => x.a === 200 && x.g === 'marketing'); if (c) await coPost({ action: 'delete', id: c.id }, ''); await tdPost({ action: 'me' }, ''); await tdPost({ action: 'callgoal', n: 0 }, ''); });
    await page.evaluate(async () => { mtClose(); await pqPost({ action: 'delete', ids: pqData().people.map(p => p.id) }, ''); for (const x of [...tdData().items.filter(t => t.pid), ...tdData().done]) await tdPost({ action: 'delete', id: x.id }, ''); }); }
  ok(!errors.length, `no page errors (${errors.slice(0, 3).join(' | ')})`);
  await device.close();

  // What phones really get (the release build) goes over this one and keeps everything.
  desk.stop(); adb('install', '-r', path.join(__dirname, 'apks', 'ship.apk')); ok(version() === 900001, 'the shipped build installs over it');
  sh(`am start -W -n ${PKG}/.MainActivity`); ok(await until(() => nodes().some(k => /statements|clients/i.test(k.text)), 60000), 'it opens with the book'); await calm(); await wait(2500); shot('y-4-shipped');
  ok(!/DEBUGGABLE/.test(sh(`dumpsys package ${PKG} | grep -i flags`)), 'and a computer it is plugged into can\'t read its files');

  // Updating by itself, against the real published version. (a) First time: Roost asks once, Android asks once.
  const pub = JSON.parse(execFileSync('curl', ['-fsSL', 'https://github.com/lostak/roost/releases/download/android/version.json'], { encoding: 'utf8' })).versionCode;
  const old = path.join(__dirname, 'apks', 'old.apk');
  adb('uninstall', PKG); adb('install', old); sh(`appops set ${PKG} REQUEST_INSTALL_PACKAGES allow`);
  ok(version() === 1, 'an old Roost (version 1) is on the phone');
  // the test phone sometimes has Wi-Fi without the internet behind it: that isn't Roost's to pass or fail
  for (let i = 0; i < 4 && !await until(() => /VALIDATED/.test(sh('dumpsys connectivity | grep "NetworkAgentInfo{" || true')), 20000); i++) {
    if (i === 1) { console.log('the test phone has no internet; starting it again'); adb('reboot'); await wait(6000); adb('wait-for-device'); await until(() => /1/.test(sh('getprop sys.boot_completed || true')), 180000); await wait(8000); sh('input keyevent 82; wm dismiss-keyguard || true'); }
    else { console.log('the test phone has no internet; Wi-Fi off and on'); sh('svc wifi disable; svc data disable'); await wait(3000); sh('svc wifi enable; svc data enable'); } }
  sh(`am start -W -n ${PKG}/.MainActivity`);
  ok(await tapText(/^install$/i, 90000), 'Roost offers the new version'); await wait(2500); shot('u-android-asks');
  await tapText(/^(update|install)$/i, 30000);
  ok(await until(() => version() === pub, 90000), `it updated to the published version ${pub} (now ${version()})`);
  // (b) After that: nothing to tap, it goes in when Roost leaves the screen.
  adb('uninstall', PKG); adb('install', old); adb('install', '-r', '-i', PKG, old); // Android only records an installer that is already on the phone
  ok(sh(`pm list packages -i ${PKG}`).includes(`installer=${PKG}`), 'Roost counts as its own installer, as after its first update'); sh(`appops set ${PKG} REQUEST_INSTALL_PACKAGES allow`);
  sh(`am start -W -n ${PKG}/.MainActivity`);
  await until(() => sh(`run-as ${PKG} ls cache/updates`).includes(`Roost-${pub}.apk`), 90000); await wait(2000);
  ok(version() === 1, 'the new version waits while Roost is on screen'); sh('input keyevent KEYCODE_HOME');
  ok(await until(() => version() === pub, 90000), `then it updates by itself with no taps (now ${version()})`);
  // Android stops the old one a moment after the new version number shows: opened in that same moment it goes with it
  await wait(3000); sh('logcat -c'); sh(`am start -W -n ${PKG}/.MainActivity`); await wait(6000); shot('u-after');
  ok(front().includes(PKG) && !new RegExp('Process: ' + PKG.replace(/\./g, '\\.')).test(sh('logcat -d -s AndroidRuntime:E')), 'and the updated Roost opens');

  console.log(`phone-check: ${n - bad} of ${n} passed`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); try { shot('zz-error'); console.log(sh('logcat -d -t 400').split('\n').filter(l => /chromium|lostak|AndroidRuntime|ANR/i.test(l)).slice(-40).join('\n')); } catch (x) {} process.exit(1); });
