---
name: giacometti
description: Read, edit and photograph a Roblox place through headless Studio with few tokens. Use for any Roblox Studio work (inspecting the tree, reading or changing scripts, running Luau, taking pictures) when the giacometti command is available.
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

## Safety
- `push` refuses when the script changed in Studio since `pull` (Team Create). Pull again and redo the edit.
- `save` writes a version to Roblox. It never publishes, and this tool cannot publish.
- Do not start playtests unless the user asks.
- `close` when the whole task is done, not between edits.

## Gotchas
- Paths are `Workspace.Folder.Name`; write `Workspace/Folder/v1.2` when a name contains a dot.
- `run` is edit mode: no LocalPlayer, and nothing draws until a picture is taken, so calls that wait for rendering can hang.
- `MeshPart:ApplyMesh` clears `TextureID`; set it again.
- `require` in `run` returns a cached module; `loadstring` its source to test a fresh edit.
- Anything else Studio offers is under `tool <name> '<json>'`; `tools <name>` shows one tool's arguments.
