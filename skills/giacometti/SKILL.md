---
name: giacometti
description: Read, edit and photograph a Roblox place through headless Studio with few tokens, move meshes in and out, and publish. Use for any Roblox Studio work (inspecting the tree, reading or changing scripts, running Luau, taking pictures), for exporting, uploading or importing meshes, for finding what players can or cannot see from given spots, and for publishing a place or restarting its servers, when the giacometti command is available.
---

# giacometti

`giacometti <command>` drives headless Roblox Studio. `giacometti help` lists every command.

## Before starting
- `giacometti status` first. If a headless Studio is listed, use it.
- `giacometti start <placeId>` opens one. **One session per account and place:** it disconnects a normal Studio window holding the same place. If `start` refuses, ask the user; do not add `--force` yourself.
- About 4 GB of memory with a place loaded. Never run two.

## What the user has to set up
Check what the task needs before you start. If something is missing, tell the user which item, why, and how to fix it, in plain words. Do not work around it.
- **Node 18 or newer**, and the `giacometti` command itself: `npm link` in the cloned repository.
- **Roblox Studio with headless mode, signed in** to an account that can edit the place. Only the user can sign in.
- **Their own Open Cloud API key**, only for `review`, `download`, `versions`, `publish`, `restart`, `upload`, textures in `export`, and `import` of a file. Everything else works without it.
  - They make it at https://create.roblox.com/dashboard/credentials, with read and write access to assets, for the account or group that owns the game. `restart` also needs write access to that experience.
  - It goes in the `ROBLOX_OPEN_CLOUD_API_KEY` environment variable, or in a file named by `~/.giacometti.json`: `{"keyFile": "path/to/.env"}`, with the line `ROBLOX_OPEN_CLOUD_API_KEY=...`.
  - Never ask them to paste the key into the chat, and never print it or commit it.
- `no API key` means it is not set up. An answer of 401 or 403 means the key is wrong, expired, or not allowed to touch that game.
- **Python with Pillow** is needed for `visible`. Without it `look` gives separate pictures.

## Spend few tokens
1. Look in this order: `tree` (narrow path, low `-d`), `find`, `grep`, `lines`, `info`. Never dump a whole service or script to read a few lines.
2. To change code: `pull` the script to a local file, edit it with your own file tools, `push`. Never paste a whole source into `run`.
3. For several questions or changes, write one Luau file that returns a short string and `run` it once.
4. Long output is cut and saved to a file. Search that file instead of raising `--max`.
5. Pictures cost the most. `look <path>` gives one sheet of all sides; use `--angles front,close` when that is enough. A black or blocked tile means that camera is inside a wall.

## Meshes
- `export <path>` writes a `.glb`: meshes, blocks, colour textures, bones and weights, 1 stud = 1 unit. It names what it left out (wedges, unions, meshes you may not read).
- `import <file> [parent]` uploads `.glb` or `.fbx`, then places it anchored. `import <assetId>` places one that is already uploaded, so never upload the same file twice.
- `import <file|assetId> --onto <MeshPart>` swaps only the geometry. Size, place, texture, bones and children stay. The file must hold one mesh.
- `upload <file>` for pictures and sounds. The owner is the open place's owner unless you give `--group` or `--user`.
- `review <assetId>...` says whether an upload is `Approved`, `Reviewing` or `Rejected`. An upload that says `Reviewing` can still be refused later, and plays or shows as nothing until it is approved. Never upload a rejected file again.
- Uploads are permanent and moderated. Look at the thing first and check it against Roblox's current rules.
- After an import, `look` at it. Files from Blender can arrive turned.

## What can be seen
`visible` answers "which of these parts can a player ever see from here?" from real pictures, so walls, hills and other parts in the way all count. Use it to find scenery that is drawn for nothing, or to prove that something is hidden.
1. `download <placeId> -o copy.rbxl`, then `start copy.rbxl`. The scan repaints the whole map, so it refuses to run in a real place.
2. `visible <path>... --views views.txt -o unseen.json`. A view is `x y z lookX lookY lookZ`, one per line. For a room, put the cameras just outside each window and door, looking out: whatever is seen from further inside passes through there too.
   - `--open <path,path>` leaves out doors that can open. See-through parts are already left out.
   - `--gaps 0.7` for leaves and fences with see-through textures. Without it they count as solid and hide what is behind them.
   - Pictures needed: views x digits, and twice that with `--gaps`. 3,000 parts take 5 digits. Run long scans in the background.
3. `close`, `start <placeId>`, then `mark unseen.json <Tag>` tags the parts nobody can see. Only code that reads the tag hides them.
4. Check it from other spots than the ones you scanned: paint the tagged parts bright pink in a copy and look for pink.

Scan again when walls, windows or the parts themselves move. Views you did not give are not covered.

## Publishing
Only when the user says so, each time. No Studio is needed.
1. `save` if a headless Studio has edits, then `versions <placeId>`.
2. After adding sounds or pictures, `review` with the place open checks every one it uses. Swap out what is not approved before publishing. `Unreadable` means this key may not see that asset.
3. `publish <placeId> --version <n> [--to id,id]` shows the plan. Without `--to` it is that place alone; with it, list every place, the first one too.
4. The same line with `--yes` publishes, then checks that the live file matches.
   - When Roblox answers `Server is busy`, it sends again by itself: 3 sends, waiting 2 then 4 minutes, so give the command 10 minutes or run it in the background. `--attempts 1` turns that off; up to 5 is allowed. Every other error stops at once.
   - Still busy after that: the place probably has a Team Create server, which stays a while after people leave. Ask the user to have everyone close the place, wait, then publish again. It refuses to send to any place saved since the check at the start of the command, including a save during another place's wait.
5. `restart <placeId>... --yes` only if asked. It disconnects players on older versions, in the named places only.

**Rollback** is publishing an older version again: `publish <placeId> --version <old> --force --yes`, only when the user asks. The plan shows the "live now" number before each publish; keep it. `--force` is needed because the old version is not the newest save, and it also skips the unsaved-work check on the other places, so read the plan without `--yes` first.

In every other case, if it refuses because a newer save exists, someone else may have saved. Find out what changed; do not reach for `--force`.

## Whole place in git (off unless switched on)
For projects that keep every script in a git folder whose paths match Studio (`ServerScriptService/Services/Shop.luau` is `ServerScriptService.Services.Shop`). The user turns it on with `"sync": true` in `~/.giacometti.json`, or `GIACOMETTI_SYNC=1`. If it says it is off, tell them; do not turn it on yourself.
- `sync pull [-o dir]` writes every script under the roots into the folder.
- `sync drift [ref]` lists scripts that differ between Studio and that commit. Run it right before every push: a teammate may have edited in Studio.
- `sync push <base> [head]` writes the scripts changed between the two commits. It refuses any script Studio changed since `base`, and never creates or deletes scripts: add new ones with `new` first.
- `--repo dir` (default: here) and `--roots ServerScriptService,ReplicatedStorage.Shared` (default: ServerScriptService, ReplicatedStorage, StarterPlayer, StarterGui).
- A name with `.` or `/` in it cannot map to a file, so it stops and names the script to rename.

## Team Create
In a Team Create place, headless Studio joins the live session.
- Every edit reaches the others at once and stays, even after `close` without `--save`. A `push` there is as good as a save, so ask the user first.
- Tests and checks must never create or change instances. Load new modules from their text with `loadstring` instead.
- A teammate's open script draft from an older copy can overwrite a pushed script when they commit it. Check drift before and after pushing, and ask the user to have teammates reload their scripts.
- `publish` fails with `Server is busy` while a Team Create server runs (see Publishing).

## Safety
- `push` refuses when the script changed in Studio since `pull` (Team Create). Pull again and redo the edit.
- `save` writes a version to Roblox. It never publishes.
- Do not start playtests unless the user asks.
- `close` when the whole task is done, not between edits.

## Gotchas
- Paths are `Workspace.Folder.Name`; write `Workspace/Folder/v1.2` when a name contains a dot.
- `run` is edit mode: no LocalPlayer, and nothing draws until a picture is taken, so calls that wait for rendering can hang.
- `MeshPart:ApplyMesh` clears `TextureID`; `import --onto` keeps it.
- `require` in `run` returns a cached module; `loadstring` its source to test a fresh edit.
- Anything else Studio offers is under `tool <name> '<json>'`; `tools <name>` shows one tool's arguments.
