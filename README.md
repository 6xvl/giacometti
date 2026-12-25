# Giacometti

**A skill for AI agents that work in headless Roblox Studio with few tokens.** It reads only what is asked, edits scripts as local files, and photographs a model from every side.

![A chair photographed from six sides in one picture](docs/chair-sheet.jpg)

One command, one picture. The front view looks fine; the **back** view shows that one leg stops short of the floor.

Named after Alberto Giacometti, the sculptor known for very thin figures.

![The agent talks to giacometti, which talks to StudioMCP and headless Studio; scripts go to local files](docs/how.svg)

## What it does

Studio ships its own MCP server. Loaded as it is, its tool list and descriptions are about 100,000 characters before the agent has done anything (measured on the build this was written against). Giacometti talks to the same server from a shell command, so the agent loads a skill of about 3,700 characters and the output it asks for.

1. opens a place with no window
2. shows the tree with repeated parts collapsed, and searches scripts
3. copies a script to a file and writes it back, only if nobody changed it meanwhile
4. checks syntax before writing
5. photographs an object from six sides as one picture
6. moves meshes both ways: out to a `.glb` for Blender with textures and bones, and back in
7. saves, and publishes only when told to, after showing the plan

## Examples

Real output from a demo place with a chair and a short script.

**Looking around** without dumping the whole place:

```text
$ giacometti tree Workspace.Chair
Seat Part
Leg Part x4
Post Part x2
Back Part

$ giacometti info Workspace.Chair
Workspace.Chair Model
PrimaryPart=Workspace.Chair.Seat
@Price=120
children=8

$ giacometti grep priceWithTax
ServerScriptService.Shop
 3: local function priceWithTax(price)
 7: chair:SetAttribute("Total", priceWithTax(chair:GetAttribute("Price")))
```

**Fixing a bug** (the price was multiplied by 0.2 instead of 1.2). The script's source never passes through the conversation:

```text
$ giacometti pull ServerScriptService.Shop
.../Shop.luau  8 lines

  (the agent changes one line in the file)

$ giacometti push Shop.luau
OK ServerScriptService.Shop 178 bytes
```

![A script is pulled to a local file, one line is changed, and it is pushed back. Nothing is written if someone else changed it or it will not run](docs/edit.svg)

**Checking a model from every side:**

`giacometti look Workspace.Chair` takes the front, back, left, right, top and a close view, and returns them as one picture. It made the image at the top of this page.

**Taking a model to Blender and back:**

```text
$ giacometti export Workspace.Chair -o chair.glb
.../chair.glb  8 parts, 96 triangles, 0 textures

$ giacometti import chair.glb Workspace --name NewChair
```

`import <file> --onto <MeshPart>` swaps only the geometry of a part that is already there and keeps its texture, size and bones.

**Publishing.** Without `--yes` it only says what it would do. With it, the version goes live and the live file is downloaded again and compared:

```text
$ giacometti publish 1234 --version 57 --to 1234,5678
publish 1234 version 57 to:
 1234 "Lobby", live now: version 52 (2026-01-10 14:23 UTC)
 5678 "Game", live now: version 18 (2026-01-10 14:23 UTC)
Nothing published. Players get this the moment it runs: add --yes only when the user said to publish.
```

It refuses if someone saved a newer version than the one you name.

If Roblox answers `Server is busy`, it sends again: 3 sends in all, waiting 2 then 4 minutes, each one printed. `--attempts <1-5>` changes that, and 1 turns it off. Every other error stops at once. A place saved since the command checked it is not sent to. One known cause is a [Team Create server that is still running](https://devforum.roblox.com/t/unable-to-publish-server-is-busy-and-unable-to-process-your-request/4631358), which can outlast the retries.

To roll back, publish the older version again: `giacometti publish 1234 --version 52 --force --yes`. `--force` is needed because it is not the newest save.

## Commands

| Command | What you get |
|---|---|
| `start <placeId or file.rbxl>` | the place open with no window |
| `tree [path] [-d 2]` | outline, repeats collapsed |
| `find <name>`, `grep <text>` | matches only |
| `info <path>` | properties, attributes, tags |
| `lines <script> <from> [to]` | numbered source lines |
| `pull`, `push`, `new` | scripts as local files |
| `run <file>` | what your Luau returns |
| `look <path>`, `shot` | pictures |
| `visible <path>... --views <file>` | which parts can be seen from those spots, and which never |
| `mark <unseen.json> <Tag>` | tags on the parts nobody can see |
| `download <placeId>` | a local copy to try things on |
| `tool <name> '<json>'` | any other Studio tool |
| `save`, `close` | save a version, close Studio |
| `export <path>`, `import <file or assetId>` | meshes out to `.glb`, and in |
| `upload <file>` | the asset id of a model, picture or sound |
| `review [assetId]...` | which sounds and pictures Roblox has not approved |
| `versions`, `publish`, `restart` | newest and live versions, going live, closing old servers |
| `sync pull`, `sync drift`, `sync push` | every script in step with a git folder; off until you switch it on |

`giacometti help` lists every option.

## Install

You need Node 18 or newer, a signed-in Roblox Studio with headless mode, Python with Pillow for `visible` (and for `look` to combine its pictures), and an AI agent that can run commands on your computer.

```bash
git clone https://github.com/6xvl/giacometti
cd giacometti
npm link
```

Then give it to your agent. It uses the open [Agent Skills](https://agentskills.io) format:

- **Claude Code:** put `skills/giacometti` in `~/.claude/skills/`
- **Other agents with skills** (Codex, Cursor, Gemini CLI, Copilot and more): put it in your agent's skills folder
- **Any other agent:** say: *Run `giacometti help` and use it for Studio work.*
- **Agents that only speak MCP:** use the one-tool server:

```json
{ "mcpServers": { "giacometti": { "command": "node", "args": ["/path/to/giacometti/bin/giacometti-mcp.mjs"] } } }
```

Uploading, publishing and exporting textures use Roblox Open Cloud, so they need an [API key](https://create.roblox.com/docs/cloud/auth/api-keys) allowed to read and write your assets (and to manage the experience for `restart`). Put it in `ROBLOX_OPEN_CLOUD_API_KEY`, or name the file that holds it in `~/.giacometti.json`: `{"keyFile": "path/to/.env"}`. It is never printed.

## Use

```
Use giacometti to find why the shop charges the wrong price
```

## Good to know

- **One session per account and place.** Opening a place headless disconnects a Studio window that has it open. `start` refuses when it can see one.
- A loaded place takes a lot of memory (about 4 GB for the game this was built on).
- All tools on one computer share Studio's local bridge. If another one hangs it, `start` reports "Unable to reach Roblox Studio"; restart that other tool.
- `run` works in edit mode: there is no player, and it does not playtest.
- **Team Create:** headless Studio joins the live session. Edits reach your team at once and stay even if you close without saving.
- **Sync** is for projects that keep every script in git, with folders matching Studio. Turn it on with `"sync": true` in `~/.giacometti.json` (or `GIACOMETTI_SYNC=1`). `sync drift <commit>` shows what changed in Studio since then. `sync push <base> [head]` writes your changes and skips any script someone changed in Studio meanwhile.
- Made and tested on Windows. The macOS path is a guess and untested. Roblox can change its tools at any time.
- `npm test` checks publishing against a pretend Roblox, reads made-up scan pictures, checks sync against recorded replies, then checks the rest against an open headless Studio. Use a test place.
- Export covers mesh parts and blocks. Wedges, unions and other shapes are listed as left out.

## Licence

What you make with it is yours. The skill itself is not yours to republish.

- **Yes:** use it, change it for yourself, and publish or sell the games you make with it.
- **No:** republish, share or sell the skill or a changed version of it, under your name or any other.

[LICENSE](LICENSE) is the PolyForm Strict License 1.0.0 with extra permissions for what you make, and it is what counts. Not made or endorsed by Anthropic or Roblox.

## Star History

<a href="https://www.star-history.com/?repos=6xvl%2Fgiacometti&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=6xvl/giacometti&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=6xvl/giacometti&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=6xvl/giacometti&type=date&legend=top-left" />
 </picture>
</a>
