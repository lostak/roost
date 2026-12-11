'use strict';
// Phone sync over Tailscale.
//
// The Roost phone app pulls the same data as roost-sync.json.gz (statement numbers and settings,
// never the PDFs) straight from the desktop, over Bradley's own tailnet:
//
//   phone --tailnet--> Tailscale Serve (desktop, port 47813, path /roost) --> 127.0.0.1:<port>/api/tailnet-sync
//
// Nothing listens beyond 127.0.0.1. Tailscale Serve adds a Tailscale-User-Login header naming the
// tailnet user who sent the request (and strips one a client tries to send), so a request is only
// answered when it arrived through Serve from a signed-in tailnet user, and, when config.json has
// "tailnet_owner", only from that login.
//
// ROOST_TAILNET_ONLY=1 runs a server that answers nothing but this endpoint (and /api/tailnet-ping),
// for the always-on background copy that Serve points at.

const crypto = require('crypto');

const SYNC_PATH = '/api/tailnet-sync';
const PING_PATH = '/api/tailnet-ping';

function isLoopback(addr) {
  return /^(127\.|::1$|::ffff:127\.)/.test(String(addr || ''));
}

// Returns { ok: true, login } or { ok: false, code, message }.
function checkTailnetRequest(req, cfg) {
  if (!isLoopback(req.socket && req.socket.remoteAddress)) {
    return { ok: false, code: 403, message: 'Phone sync only answers through Tailscale Serve on this computer.' };
  }
  const login = String(req.headers['tailscale-user-login'] || '').trim();
  if (!login) {
    return { ok: false, code: 403, message: 'Phone sync needs a request from your tailnet (no Tailscale login on this request).' };
  }
  const owner = String((cfg && cfg.tailnet_owner) || '').trim().toLowerCase();
  if (owner && login.toLowerCase() !== owner) {
    return { ok: false, code: 403, message: 'This tailnet login isn’t allowed to sync Roost.' };
  }
  return { ok: true, login };
}

// A strong ETag over the payload so the phone can skip unchanged downloads.
function etagFor(body) {
  return '"' + crypto.createHash('sha256').update(body).digest('base64url').slice(0, 27) + '"';
}

function pathOf(url) {
  const p = String(url || '').split('?')[0];
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}

module.exports = { SYNC_PATH, PING_PATH, isLoopback, checkTailnetRequest, etagFor, pathOf };
