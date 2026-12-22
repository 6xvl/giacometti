---
name: giacometti
description: Read, edit and photograph a Roblox place through headless Studio with few tokens, move meshes in and out, and publish. Use for any Roblox Studio work (inspecting the tree, reading or changing scripts, running Luau, taking pictures), for exporting, uploading or importing meshes, and for publishing a place or restarting its servers, when the giacometti command is available.
---

# giacometti

`giacometti <command>` drives headless Roblox Studio. `giacometti help` lists every command.

## Before starting
- `giacometti status` first. If a headless Studio is listed, use it.
- `giacometti start <placeId>` opens one. **One session per account and place:** it disconnects a normal Studio window holding the same place. If `start` refuses, ask the user; do not add `--force` yourself.
- About 4 GB of memory with a place loaded. Never run two.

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
- Uploads are permanent and moderated. Look at the thing first and check it against Roblox's current rules.
- After an import, `look` at it. Files from Blender can arrive turned.

## Publishing
Only when the user says so, each time. No Studio is needed.
1. `save` if a headless Studio has edits, then `versions <placeId>`.
2. `publish <placeId> --version <n> [--to id,id]` shows the plan. Without `--to` it is that place alone; with it, list every place, the first one too.
3. The same line with `--yes` publishes, then checks that the live file matches.
4. `restart <placeId>... --yes` only if asked. It disconnects players on older versions, in the named places only.

If it refuses because a newer save exists, someone else may have saved. Find out what changed; do not reach for `--force`.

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
