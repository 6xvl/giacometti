// sync: keeps a git folder of scripts and the open headless Studio in step.
// A script's file path is its Studio path: ServerScriptService.Services.Shop <-> ServerScriptService/Services/Shop.luau
//   pull   every script under the roots into a folder
//   drift  scripts that differ between Studio and a git commit
//   push   scripts changed between two commits into Studio; refuses any script Studio changed since the first
// Off unless switched on, see enabled().
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

export const DEFAULT_ROOTS = ["ServerScriptService", "ReplicatedStorage", "StarterPlayer", "StarterGui"];
const CHUNK = 400_000; // source bytes per Studio call; halved if the reply comes back cut off
const BIN = fileURLToPath(new URL("../bin/giacometti.mjs", import.meta.url));

/** On when GIACOMETTI_SYNC=1, or "sync": true in ~/.giacometti.json. */
export function enabled() {
  if (process.env.GIACOMETTI_SYNC !== undefined) return process.env.GIACOMETTI_SYNC === "1";
  const config = join(homedir(), ".giacometti.json");
  try {
    return existsSync(config) && JSON.parse(readFileSync(config, "utf8")).sync === true;
  } catch {
    return false;
  }
}

let roots = DEFAULT_ROOTS;
let studio;
/** roots: Studio paths such as "ReplicatedStorage.Shared"; studio: the --studio id, if any. */
export function configure(opts = {}) {
  if (opts.roots) roots = opts.roots;
  studio = opts.studio;
}

// The one place giacometti is started; tests replace it.
let gia = (args) => {
  try {
    return execFileSync(process.execPath, [BIN, ...args, ...(studio ? ["--studio", studio] : [])], { encoding: "utf8", maxBuffer: 256 << 20, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    const said = String(e.stderr ?? "").trim().replace(/^error: /, "");
    throw new Error(said || e.message);
  }
};
export function setGiacometti(fn) { gia = fn; }

const lf = (s) => s.replace(/\r\n/g, "\n");
const tidy = (s) => lf(s).replace(/[ \t]+$/gm, "").trimEnd();
const same = (a, b) => tidy(a) === tidy(b);
const fileOf = (studioPath) => studioPath.split(".").join("/") + ".luau";

// Returns one chunk of { path: source }, starting at script number `from` in path order. Paths are
// built name by name because GetFullName cannot be split again when a name holds a dot.
export const dumpCode = (from, limit, under = roots) => String.raw`local Editor = game:GetService("ScriptEditorService")
local Http = game:GetService("HttpService")
local all, bad, seen = {}, {}, {}
for _, names in {${under.map((r) => "{" + r.split(".").map((n) => JSON.stringify(n)).join(", ") + "}").join(", ")}} do
  local root = game:GetService(names[1])
  for i = 2, #names do root = root and root:FindFirstChild(names[i]) end
  if not root then error("no " .. table.concat(names, ".") .. " in this place; check --roots") end
  for _, d in root:GetDescendants() do
    if d:IsA("LuaSourceContainer") then
      local names, at, ok = {}, d, true
      while at and at ~= game do
        local n = at.Name
        if n == "" or n:find('[%./\\:%*%?"<>|%c]') or n:find(" $") then ok = false end
        table.insert(names, 1, n)
        at = at.Parent
      end
      local path = table.concat(names, ".")
      if not ok then
        table.insert(bad, table.concat(names, " > "))
      elseif seen[path:lower()] then
        table.insert(bad, path .. " (two scripts share this file name)")
      else
        seen[path:lower()] = true
        table.insert(all, { path, d })
      end
    end
  end
end
if #bad > 0 then return Http:JSONEncode({ bad = bad }) end
table.sort(all, function(a, b) return a[1] < b[1] end)
local sources, size = {}, 0
for i = ${from + 1}, #all do
  local source = Editor:GetEditorSource(all[i][2])
  if size > 0 and size + #source > ${limit} then break end
  sources[all[i][1]] = source
  size += math.max(#source, 1)
end
return Http:JSONEncode({ total = #all, sources = sources })`;

// Every script source under the roots as a Map of Studio path to source, in a few calls.
export function dump(limit = CHUNK) {
  const work = mkdtempSync(join(tmpdir(), "giacometti-sync-"));
  const file = join(work, "dump.luau");
  const sources = new Map();
  try {
    for (let total = null; total === null || sources.size < total; ) {
      writeFileSync(file, dumpCode(sources.size, limit));
      const out = gia(["run", file, "--max", "1000000000"]).trim();
      if (!out.startsWith("{")) throw new Error("Studio did not return the scripts: " + out.slice(0, 500));
      let reply;
      try { reply = JSON.parse(out); } catch {
        if (limit < 2000) throw new Error(`the reply was cut off or is not JSON (${out.length} characters): ...${out.slice(-200)}`);
        limit = Math.floor(limit / 2);
        continue;
      }
      if (reply.bad) throw new Error("these names cannot be mapped to a file, rename them in Studio:\n  " + reply.bad.join("\n  "));
      const before = sources.size;
      total ??= reply.total;
      for (const [path, source] of Object.entries(reply.sources)) sources.set(path, source);
      if (reply.total !== total || sources.size !== before + Object.keys(reply.sources).length || (sources.size === before && total > 0))
        throw new Error("the scripts changed while they were being read; run it again");
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return sources;
}

// Writes the script and the .gia note that lets `giacometti push` refuse a stale write.
function writePulled(into, path, source) {
  const file = join(into, fileOf(path));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, lf(source));
  writeFileSync(file + ".gia", JSON.stringify({ path, source }));
  return file;
}

export function pull(into) {
  const sources = dump();
  for (const [path, source] of sources) writePulled(into, path, source);
  return [...sources.keys()];
}

// quotepath off: git otherwise escapes non-ASCII names and they no longer end in .luau
function git(repo, args) {
  return execFileSync("git", ["-C", repo, "-c", "core.quotepath=false", ...args], { encoding: "utf8", maxBuffer: 256 << 20 });
}

// All of `files` at `ref` from one git process; one `git show` per script costs seconds on Windows.
function showAll(repo, ref, files) {
  const out = execFileSync("git", ["-C", repo, "cat-file", "--batch"], { input: files.map((f) => `${ref}:${f}\n`).join(""), maxBuffer: 256 << 20 });
  let at = 0;
  return new Map(files.map((f) => {
    const end = out.indexOf(10, at);
    const header = out.toString("utf8", at, end);
    const size = Number(/ blob (\d+)$/.exec(header)?.[1]);
    if (!Number.isFinite(size)) throw new Error(`git cannot read ${ref}:${f}: ${header}`);
    at = end + 1 + size + 1;
    return [f, out.toString("utf8", end + 1, end + 1 + size)];
  }));
}

// Scripts whose Studio source differs from git `ref`, plus scripts only on one side.
export function drift(ref = "HEAD", repo = process.cwd()) {
  const studioNow = new Map([...dump()].map(([path, source]) => [fileOf(path), source]));
  const under = roots.map((r) => r.split(".").join("/") + "/");
  const tracked = git(repo, ["ls-tree", "-r", "--name-only", ref]).split("\n").filter((f) => f.endsWith(".luau") && under.some((u) => f.startsWith(u)));
  const inGit = showAll(repo, ref, tracked);
  const report = { changed: [], onlyStudio: [], onlyGit: [] };
  for (const [f, source] of studioNow) {
    if (!inGit.has(f)) report.onlyStudio.push(f);
    else if (!same(source, inGit.get(f))) report.changed.push(f);
  }
  for (const f of tracked) if (!studioNow.has(f)) report.onlyGit.push(f);
  return report;
}

// Writes base..head changes into Studio. Each script must still match `base` in Studio, so nobody's
// newer edit is overwritten. New or deleted scripts are reported, never created or removed here.
export function push(base, head = "HEAD", repo = process.cwd()) {
  const rows = git(repo, ["diff", "--name-status", base, head]).trim().split("\n").filter(Boolean).map((l) => l.split("\t"));
  const result = { pushed: [], already: [], failed: [], stale: [], skipped: [] };
  const changed = [];
  for (const [status, file] of rows) {
    if (!file.endsWith(".luau")) continue;
    if (status !== "M") result.skipped.push(`${status} ${file}`);
    else changed.push(file);
  }
  if (!changed.length) return result;
  const studioNow = new Map([...dump()].map(([path, source]) => [fileOf(path), { path, source }]));
  const work = mkdtempSync(join(tmpdir(), "giacometti-sync-push-"));
  try {
    for (const file of changed) {
      const now = studioNow.get(file);
      const next = git(repo, ["show", `${head}:${file}`]);
      if (!now || !same(now.source, git(repo, ["show", `${base}:${file}`]))) {
        // Studio already at head means an earlier run wrote it, not that someone else edited it
        result[now && same(now.source, next) ? "already" : "stale"].push(file);
        continue;
      }
      // giacometti push checks Studio against this dump again, so a later edit is still refused
      const local = writePulled(work, now.path, now.source);
      writeFileSync(local, next);
      // keep going, so the report always says what did reach Studio
      try {
        gia(["push", local]);
        result.pushed.push(file);
      } catch (e) {
        result.failed.push(`${file}: ${e.message}`);
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return result;
}
