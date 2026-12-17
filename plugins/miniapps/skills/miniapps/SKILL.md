---
name: miniapps
description: Scaffold, edit, validate and package AntiGem mini apps (manifest.json + offline HTML/JS) from the Mac. Use when the user asks for an AntiGem mini app, a .agapp package, or says "build an app for AntiGem".
---

# Mini Apps

Build AntiGem mini apps on this Mac with `scripts/miniapps.py` (stdlib only).
AntiGem is a phone app. Apps are plain folders of HTML, CSS and JS that run
in its WebView with the `window.AntiGem` SDK. Finished apps ship as signed
`.agapp` packages.

## Where things live

- Working copy: anywhere on the Mac, e.g. `~/mini-app-work/<folder>/`.
- The app itself: `~/mini-apps/<folder>` on the phone (AntiGem's home).
  This Mac does not write there. The user copies or syncs the folder.
- Docs: run `python3 scripts/miniapps.py docs` for the path or URL.

## Workflow

1. **Scaffold.** Do not hand-write manifest fields you are unsure of.

   ```bash
   python3 scripts/miniapps.py scaffold --out APPDIR --id com.example.thing \
     --name "Thing" --template blank
   ```

   Templates: `blank`, `tally` (a counter that saves to localStorage),
   `notes` (a note list that saves to localStorage). The generated
   `manifest.json` has `manifest_version: 1`, a valid `id`, `version 1.0.0`,
   `entry index.html` and a `theme_color`. No icon: AntiGem draws a letter
   tile instead.

2. **Edit the app.** The HTML loads no CDN and uses system fonts only.
   localStorage works and is persisted by AntiGem in its own SQLite store.
   For `window.AntiGem` APIs, only use methods read in `api-reference.md`.
   If unsure, use plain localStorage.

3. **Validate after every manifest edit.**

   ```bash
   python3 scripts/miniapps.py validate --dir APPDIR
   ```

   Prints `{"ok": true, "errors": []}` or a non-zero exit with the errors.
   Fix and re-run until `ok` is true.

4. **Permissions: declare the fewest.** No permissions means the app can
   still use its own localStorage, dialogs, toasts and haptics. Never
   declare `network.hosts` for hosts the app does not call. Never use
   `storage:all` or broad folders for a first version.

5. **Pack.**

   ```bash
   python3 scripts/miniapps.py pack --dir APPDIR --out out.agapp
   ```

   This makes an unsigned zip. AntiGem only installs signed packages.
   Signing is `agapp.mjs` from the AntiGem repo, and needs Node 18+:

   ```bash
   node agapp.mjs keygen --developer "Name" --out dev.agkey
   node agapp.mjs sign APPDIR --key dev.agkey --out out.agapp
   ```

   The key is a phone credential. Never put `.agkey` files in the app
   folder or in git.

6. **Ship to the phone.** The user moves the folder to
   `~/mini-apps/<folder>/` on the phone (development app, Developer mode
   on) or installs the signed `.agapp`.

## Limits

- No signing here. `pack` is unsigned by design.
- No phone file access. This plugin does not push to the phone.
- The scaffold writes one `index.html` per app. Multi-page apps, CSS files
  and background scripts are added by hand, then `validate` again.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
