# giacometti

Skill for AI agents: work in **headless Roblox Studio** without loading its whole tool list. Reads only what is asked, edits scripts as local files, and photographs a model from every side.

Named after Alberto Giacometti, the sculptor of very thin figures.

Studio ships its own MCP server (StudioMCP). Its tool list with descriptions is about 100,000 characters in the build this was written against. `giacometti` talks to that same server from a shell command, so an agent only pays for the short skill file and the output it asks for.

## Install

Needs Node 18+, a signed-in Roblox Studio with headless mode, and Python with Pillow if you want `look` to combine its pictures.

```
git clone https://github.com/6xvl/giacometti
cd giacometti
npm link
```

For Claude Code (or any agent that reads skills), copy `skills/giacometti` into your skills folder, for example `~/.claude/skills/`.

## Three ways to use it

| Your agent has | Use | Context cost |
|---|---|---|
| A shell and skills | the CLI + `skills/giacometti` | the skill, loaded only when needed |
| A shell, no skills | the CLI, tell it to run `giacometti help` | one short help page |
| Only MCP | `bin/giacometti-mcp.mjs` | one tool with one argument |

MCP config for the last one:

```json
{ "mcpServers": { "giacometti": { "command": "node", "args": ["/path/to/giacometti/bin/giacometti-mcp.mjs"] } } }
```

## What saves tokens

- `tree` collapses repeated siblings, and `grep`, `lines` and `find` return only matches.
- `pull` and `push` move script source between Studio and local files, so it never passes through the conversation.
- `push` writes only if Studio still holds what you pulled, and checks syntax first.
- `look` photographs an object from six sides and returns one sheet.
- Long output is cut, with the rest in a file.

## Settings

- `GIACOMETTI_DIR`: folder holding `RobloxStudioBeta` and `StudioMCP`, if not the newest install.

## Limits

Tested on Windows. The macOS path is a guess and untested. Roblox can change StudioMCP's tools or output at any time.

## Test

`npm test` with a headless Studio open on a test place. It creates a module and a part, removes them, and does not save.

Not affiliated with Roblox.
