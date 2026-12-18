// Static check of the phone app: it switches Tailscale back on by itself before it talks to the desktop (Bradley,
// Dec 18 2026: "make sure tailscale is always turned on by applications that need it if it is not already on").
// Same TailscaleLink.kt as Gertrude's and Video Studio's phone apps. No Android SDK needed: reads the Kotlin + manifest.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const MAIN = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
const SRC = path.join(MAIN, 'java', 'com', 'lostak', 'roost');
const link = fs.readFileSync(path.join(SRC, 'TailscaleLink.kt'), 'utf8').replace(/\r\n/g, '\n'); // Windows checkouts use CRLF

test('TailscaleLink asks Tailscale itself to connect, with guard rails', () => {
  assert.match(link, /package com\.lostak\.roost\n/);
  assert.match(link, /const val PKG = "com\.tailscale\.ipn"/);
  assert.match(link, /CONNECT = "com\.tailscale\.ipn\.CONNECT_VPN"/, "Tailscale's own automation intent");
  assert.match(link, /setClassName\(PKG, "\$PKG\.AutomationActivity"\)/, 'the no-UI activity first');
  assert.match(link, /setClassName\(PKG, "\$PKG\.IPNReceiver"\)/, 'the broadcast for older Tailscale');
  assert.match(link, /hasTransport\(NetworkCapabilities\.TRANSPORT_VPN\)/, 'only when no VPN is up (never fights another VPN)');
  assert.match(link, /MAX_TRIES = 3/); assert.match(link, /GAP_MS = 60_000L/);
});

test('the manifest can see Tailscale (Android 11+ package visibility)', () => {
  const m = fs.readFileSync(path.join(MAIN, 'AndroidManifest.xml'), 'utf8').replace(/\r\n/g, '\n'); // Windows checkouts use CRLF
  assert.match(m, /<queries>[\s\S]*?<package android:name="com\.tailscale\.ipn" \/>[\s\S]*?<\/queries>/);
});

test('it switches Tailscale on before reaching the desktop', () => {
  const f = fs.readFileSync(path.join(SRC, 'MainActivity.kt'), 'utf8').replace(/\r\n/g, '\n'); // Windows checkouts use CRLF
  const call = f.indexOf('TailscaleLink.connectIfDown(');
  const net = f.indexOf('for (u in BuildConfig.DESKTOP_SYNC_URLS');
  assert.ok(call > 0 && net > call, 'connectIfDown comes before the desktop fetch');
});
