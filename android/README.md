# Roost for Android

Roost's own dashboard on your phone, with no Claude account or Google sign-in needed. It is Roost Mobile
(`../mobile`, which bundles Roost's `index.html`, parser and math unchanged) running in an Android app.
`web/android-shim.js` backs it with the phone:

| Roost Mobile on claude.ai | Roost for Android |
|---|---|
| Private Claude database | A private file in the app's storage on the phone |
| Sync through the Google Drive connector | `roost-sync.json.gz` read through the Android file picker |
| Downloads | The phone's Downloads folder |
| Claude AI summary / ask | Not available (anomaly flags still work) |

## A statement from a mail
Open the PDF, tap Share (or Open with), then Roost. It's read on the phone and counted at once; the PDF itself waits in the
app's private storage until Roost on the desktop has filed it with the others, also after a restart or days without a
connection (`StatementBox.kt`; the desktop takes it at the sync address, from the app and its owner only: `takePhoneStatement`
in `server.js`). The upload box on the phone does the same. `StatementBoxTest.kt`, `test/phone-twoway.test.js`.
A receipt is shared the same way. A picture opens a new cost with it at once (or goes to the one that's open); a PDF that
turns out to be no statement has a button that does.

## Phone numbers from the contacts

Keep in touch, "Birthdays & phones", "Fill in from my contacts": Android asks once (READ_CONTACTS, for nothing else), the
app hands names, numbers, birthdays, emails and addresses to the page (`PhoneContacts.kt`), and the page matches them to the clients. Only
what's saved for a client is kept; everyone else is counted and forgotten. `test/contacts.test.js`, `PhoneContactsTest.kt`.

## Your day on the home screen
A widget with the Agenda's calls, to-dos and dates: what's late, today and the next week. A tap on a line opens it in
Roost, **+** a new to-do. Add it with **Put on home screen** on the Agenda page (or in ⇅ Sync & data, where client names
can be left off it), or from the phone's own widget list. It turns to the next day by itself; what it shows is a small
file in the app's private storage (`DayWidget.kt`, `WidgetDay.kt`, written by `web/android-shim.js`). A long press on
Roost's icon has New to-do, Call lists and Ask your book.

## Getting your statements onto the phone
**Over Tailscale (automatic).** When the phone and the desktop are both on your tailnet, Roost pulls the latest
statements and settings straight from Roost on the desktop every time it opens (and when you tap ⇅). Nothing
goes through a cloud folder. On the desktop, a background copy of Roost (`ROOST_TAILNET_ONLY=1`, port
5030 on 127.0.0.1) is published to the tailnet by Tailscale Serve:

    tailscale serve --bg --http=47813 --set-path /roost http://127.0.0.1:5030/api/tailnet-sync

It answers only requests that arrive through Serve from a signed-in tailnet user, and only the login in
`config.json` → `"tailnet_owner"` when that is set (see `tailnet.js`). If the desktop can't be reached, a manual
sync falls back to the file below.

A line at the top of every page says where the numbers came from: **Synced from desktop · 154 statements · just
now**, **Desktop not reachable, using last file**, or **Desktop not reachable · last sync 3 h ago** when nothing
newer could be fetched (statements already on the phone stay). Tap it for the details. A fallback file older than
the last desktop sync is never applied, so it can't roll statements back.

**Through a cloud folder (fallback).**
Roost on the computer (the Windows app or Start-Roost.bat) writes `roost-sync.json.gz` after every scan
into `mobile_sync_dir`, a cloud-synced folder. The file holds the statement numbers and settings, never the
PDFs.
1. On the computer: in the Windows app's tray menu choose **Set phone sync auto-save location…** and pick a Google Drive,
   OneDrive or Dropbox folder. (Or set `"mobile_sync_dir"` in `config.json`.)
2. On the phone: open Roost, tap the sync button (⇅) → **Sync from desktop**, and pick `roost-sync.json.gz`
   in that folder. You pick it once; after that Roost syncs every time you open it.
   On the computer, **⇅ Phone sync** in Roost's top bar can also set that folder, or save a one-time
   copy of `roost-sync.json.gz` to send to the phone yourself (email, USB, Drive in a browser).
PDFs uploaded on the phone are parsed on the phone and only their numbers are kept. They don't flow back
to the computer.

**What you enter goes both ways (Tailscale only).** Calls, to-dos, prospects, reviews, goals and the rest of the settings
are saved on the phone, then sent to the desktop with a POST to the same address: a moment after each change, as Roost
goes to the background, at the next opening, and when the connection is back. The line at the top says when something is
still waiting. The desktop takes it only from the app (a header no web page can send), from the tailnet's owner, and only
if its own settings are still the ones the phone started from; if not, it hands back the newer ones, the phone puts the
two together (`settingsmerge.js`) and sends that. Statements, folders and keys can't be changed this way. Raise
`SETTINGS_V` there when a module starts keeping a new field; a phone that's behind keeps its changes until it's updated.

Roost's window on the same computer opens the folder the phone syncs with when it has none of its own yet
(`phonesync/host.js` leaves its place in `~/.roost/home.json`).

## Install and updates
Download **Roost.apk** from https://github.com/lostak/roost/releases/tag/android on the phone and install
it (allow installs from your browser if asked). Every push to `main` that touches Roost builds a new APK;
the app checks for it when it opens and offers **Download**. Your statements stay on the phone.

## Signing key
`roost.keystore` signs every build so updates install over the previous version. It's committed because
the build runs on GitHub Actions without secrets. Anyone with the repo could sign an APK that installs
over Roost, so only install Roost from the release page above.

## Build locally
```
mkdir -p mobile/vendor && cd mobile/vendor
for p in pako@2.1.0 buffer@6.0.3 base64-js@1.5.1 ieee754@1.2.1; do npm pack $p && d=${p/@/-} && mkdir -p $d && tar xzf $d.tgz -C $d; done
cd ../.. && node android/scripts/build-web.js
cd android && gradle :app:assembleRelease   # what phones get; the debug build is for .github/workflows/phone-check.yml
```
