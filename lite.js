// Lite mode (Bradley, Dec 18 2026: "I want everything to run smoothly here [the laptop] ... a lite version, that runs
// cleanly on the laptop"). The same file in Roost and HiStak (test/parity.test.js), and the same idea as Gertrude's,
// My Life's and Video Studio's lite modes: one build everywhere, the mode is picked per computer.
//   Auto (the default): lite on a slow computer (4 or fewer processor threads, like the 2-core laptop) or when the
//   system asks for reduced motion; full everywhere else.  Lite / Full: the user's own pick, kept on this device.
// Lite turns off what costs a slow computer the most at idle: the drifting aurora behind the page (three huge blurred
// shapes redrawn every frame), the frosted-glass blur under the bar, cards and pop-ups, hover lifts and entrance
// animations. Every page, number and control stays the same; loading spinners still spin. The look is the
// "lite mode" CSS block (index.html in Roost, app.css in HiStak), on html.lite.
// Loaded in <head> before the page draws, so a lite computer never draws the full effects first.
(function (root) {
  'use strict';
  const KEY = 'lite.mode';
  const MODES = ['auto', 'lite', 'full'];
  const SLOW_THREADS = 4;

  // choice: 'auto' | 'lite' | 'full'; threads: navigator.hardwareConcurrency; reduced: prefers-reduced-motion;
  // phone: a touch screen with no mouse, which the reason then calls a phone.
  function decide(choice, threads, reduced, phone) {
    const here = phone ? 'this phone' : 'this computer';
    if (choice === 'lite') return { lite: true, why: 'Lite: chosen on ' + here };
    if (choice === 'full') return { lite: false, why: 'Full: chosen on ' + here };
    const n = Number(threads) || 0;
    if (n > 0 && n <= SLOW_THREADS) return { lite: true, why: 'Auto: lite, ' + here + ' has ' + n + ' processor thread' + (n === 1 ? '' : 's') };
    if (reduced) return { lite: true, why: 'Auto: lite, the system asks for reduced motion' };
    return { lite: false, why: 'Auto: full' + (n ? ', ' + here + ' has ' + n + ' processor threads' : '') };
  }
  const norm = c => (MODES.indexOf(c) >= 0 ? c : 'auto');

  const api = { KEY: KEY, MODES: MODES, SLOW_THREADS: SLOW_THREADS, decide: decide, norm: norm };

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const read = () => { try { return norm(localStorage.getItem(KEY)); } catch (e) { return 'auto'; } };
    const reducedNow = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches);
    const phoneNow = () => !!(window.matchMedia && matchMedia('(hover:none) and (pointer:coarse)').matches);
    api.choice = read;
    api.state = () => decide(read(), navigator.hardwareConcurrency, reducedNow(), phoneNow());
    api.apply = () => { const s = api.state(); document.documentElement.classList.toggle('lite', s.lite); return s; };
    api.set = c => { try { localStorage.setItem(KEY, norm(c)); } catch (e) { /* private mode: this visit only */ } return api.apply(); };
    api.on = () => document.documentElement.classList.contains('lite');
    api.apply();
    if (window.matchMedia) { try { matchMedia('(prefers-reduced-motion:reduce)').addEventListener('change', api.apply); } catch (e) { /* old engines */ } }
    window.Lite = api;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(this);
