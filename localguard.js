'use strict';
// Guards for Roost's local web server. Zero dependencies.
//
// Roost has no sign-in: it trusts whoever can reach it, so it must only be reachable by you.
//
// hostAllowed(host): refuses DNS rebinding. A web page on some site can point its own domain name at 127.0.0.1 and then
//   read this server's answers as if they were its own (client names, statements, the export ZIP). Such a request still
//   carries that site's name in its Host header, so only these Host names are answered: an IP address, a one-word
//   machine name (localhost, DESKTOP-ABC), *.localhost, *.local (this network's mDNS names), *.ts.net (Tailscale), and
//   any extra names listed in config.json "allowed_hosts".
//
// crossSite(req): refuses cross-site requests to /api/ (CSRF). Any page you visit can make your browser send a form
//   POST, or load an image URL, to 127.0.0.1; it can't make the browser claim to be Roost. Refused when the browser
//   says the request came from another site (Sec-Fetch-Site: cross-site / same-site), or when an Origin header names
//   a host other than this one. Requests without those headers (scripts, the Windows app's own checks) pass.

const net = require('net');

function hostName(hostHeader) {
  let h = String(hostHeader || '').trim().toLowerCase();
  if (h.startsWith('[')) { const i = h.indexOf(']'); return i > 0 ? h.slice(1, i) : ''; }
  return h.replace(/:\d*$/, '');
}

function hostAllowed(hostHeader, extra) {
  if (hostHeader == null || hostHeader === '') return true;   // only non-browser HTTP/1.0 clients omit Host
  const h = hostName(hostHeader);
  if (!h) return false;
  if (net.isIP(h)) return true;
  if (/^[a-z0-9_-]+$/.test(h)) return true;
  if (/\.(localhost|local|ts\.net)$/.test(h)) return true;
  const list = typeof extra === 'function' ? extra() : extra;   // a function is only called for an unusual name
  return Array.isArray(list) && list.some(x => hostName(x) === h);
}

function crossSite(req) {
  const hd = req.headers || {};
  const sfs = String(hd['sec-fetch-site'] || '').toLowerCase();
  if (sfs) return sfs !== 'same-origin' && sfs !== 'none';
  const origin = hd.origin;
  if (origin == null || origin === '') return false;
  let o;
  try { o = new URL(String(origin)).host.toLowerCase(); } catch { return true; }   // includes Origin: null
  return o !== String(hd.host || '').toLowerCase();
}

// The page loads nothing from other sites: Chart.js and the fonts ship with Roost (vendor/), so scripts, styles, fonts
// and requests are this server only (the page's own inline script and styles included). No framing either.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; " +
  "img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

// The receipt reader runs in a worker of its own, which may run WebAssembly (it can't touch the page). The page can't.
const WORKER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";

// Headers on every answer: the CSP above (no framing: clickjacking a local app), no MIME sniffing, no Referer to other
// sites, and /api/ answers (client names, figures) never cached.
function applyHeaders(req, res) {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (String(req.url || '').startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
}

module.exports = { hostAllowed, crossSite, applyHeaders, hostName, CSP, WORKER_CSP };
