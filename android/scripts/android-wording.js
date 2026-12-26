// Wording for the Android app, applied by build-web.js on top of the Roost Mobile build.
// Roost Mobile (claude.ai) syncs through Google Drive and stores data with the user's Claude account; the
// Android app pulls from Roost on the desktop over Tailscale and keeps everything on the phone. Each patch
// finds its text exactly (in mobile/build.js's output) or the build stops, so wording can't silently drift.
// Text that changes while the app runs (the Sync button while syncing, status lines) lives in
// mobile/mobile-runtime.js behind IS_ANDROID.
'use strict';

const PATCHES = [
  ['title="Sync from laptop" aria-label="Sync from laptop"',
    'title="Sync from desktop" aria-label="Sync from desktop"', 'appbar sync button'],
  ["{type:'action',label:'Sync from laptop',",
    "{type:'action',label:'Sync from desktop',", 'palette sync'],
  ['to bring over everything Roost has on your laptop',
    'to bring over everything Roost has on your desktop', 'first-run hint'],
  ['In Roost Mobile the summary is written by Claude, only when you ask. Questions are answered right here from your own statements.',
    'In the Android app the summary is off (it needs Claude). Questions and the flags below are worked out right here, from your own statements.', 'ai banner'],
  ['onclick="RM.sync()">Sync from laptop</button>',
    'onclick="RM.sync()">Sync from desktop</button>', 'dialog sync button'],
  ['No Google Drive set up? Pick <code>.parse_cache.json</code> and/or <code>config.json</code> from your Roost folder.',
    'Can&rsquo;t reach the desktop over Tailscale? Copy <code>.parse_cache.json</code> and/or <code>config.json</code> from your Roost folder to this phone and pick them here.', 'dialog import hint'],
  ['Stored privately with Roost Mobile (only you can read it) and available on any device you&rsquo;re signed in to Claude on.',
    'Stored privately in the app on this phone, with no account. Sync copies your statements here from your desktop over Tailscale. Calls, to-dos, notes, phone numbers and goals go both ways, whichever one you enter them on. A statement you add on this phone stays here.', 'dialog your data'],
  ['Delete every statement and setting saved in Roost Mobile, on every device? Your laptop and its PDFs aren&rsquo;t touched.',
    'Delete every statement and setting saved on this phone? Roost on your desktop and its PDFs aren&rsquo;t touched, and Sync brings them back.', 'dialog delete confirm'],
];

// Applies every patch to the built page; throws naming the first one whose text is missing.
function applyAndroidWording(html) {
  for (const [from, to, label] of PATCHES) {
    if (!html.includes(from)) throw new Error('Roost Mobile build changed — Android wording cannot find: ' + label);
    html = html.split(from).join(to);
  }
  return html;
}

module.exports = { PATCHES, applyAndroidWording };
