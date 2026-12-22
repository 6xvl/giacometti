# Giacometti

**A skill for AI agents that work in headless Roblox Studio with few tokens.** It reads only what is asked, edits scripts as local files, and photographs a model from every side.

![A chair photographed from six sides in one picture](docs/chair-sheet.jpg)

One command, one picture. The front view looks fine; the **back** view shows that one leg stops short of the floor.

Named after Alberto Giacometti, the sculptor known for very thin figures.

```mermaid
flowchart LR
    A[AI agent] -- short commands --> G[giacometti]
    G -- short answers --> A
    G <--> M[StudioMCP<br/>ships with Studio]
    M <--> S[Headless Roblox Studio]
    A <-- edits --> F[(local .luau files)]
    G <-- pull / push --> F
```

## What it does

Studio ships its own MCP server. Loaded as it is, its tool list and descriptions are about 100,000 characters before the agent has done anything (measured on the build this was written against). Giacometti talks to the same server from a shell command, so the agent loads a skill of about 2,200 characters and the output it asks for.

1. opens a place with no window
2. shows the tree with repeated parts collapsed, and searches scripts
3. copies a script to a file and writes it back, only if nobody changed it meanwhile
4. checks syntax before writing
5. photographs an object from six sides as one picture
6. saves. It cannot publish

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

```mermaid
sequenceDiagram
    participant A as Agent
    participant G as giacometti
    participant S as Studio
    A->>G: pull Shop
    G->>S: read source
    G-->>A: Shop.luau
    A->>A: edit the file
    A->>G: push Shop.luau
    G->>S: write if unchanged and it compiles
    alt someone else edited it, or a syntax error
        G-->>A: refused, nothing written
    else
        G-->>A: OK
    end
```

**Checking a model from every side:**

`giacometti look Workspace.Chair` takes the front, back, left, right, top and a close view, and returns them as one picture. It made the image at the top of this page.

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
| `tool <name> '<json>'` | any other Studio tool |
| `save`, `close` | save a version, close Studio |

`giacometti help` lists every option.

## Install

You need Node 18 or newer, a signed-in Roblox Studio with headless mode, Python with Pillow if you want `look` to combine its pictures, and an AI agent that can run commands on your computer.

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

## Use

```
Use giacometti to find why the shop charges the wrong price
```

## Good to know

- **One session per account and place.** Opening a place headless disconnects a Studio window that has it open. `start` refuses when it can see one.
- A loaded place takes a lot of memory (about 4 GB for the game this was built on).
- All tools on one computer share Studio's local bridge. If another one hangs it, `start` reports "Unable to reach Roblox Studio"; restart that other tool.
- `run` works in edit mode: there is no player, and it does not playtest.
- Made and tested on Windows. The macOS path is a guess and untested. Roblox can change its tools at any time.
- `npm test` checks it against an open headless Studio. Use a test place.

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
