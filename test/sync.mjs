// node --test test/sync.mjs
// giacometti is replaced by replies shaped like `giacometti run` output (the value plus a newline).
// The last test runs the real dump Luau in luau.exe against a fake game tree.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { configure, dump, dumpCode, drift, pull, push, setGiacometti } from "../lib/sync.mjs";

// The fake places use a top folder "A" as well as the usual ones.
configure({ roots: ["A", "ServerScriptService", "ReplicatedStorage.Shared", "StarterPlayer", "StarterGui"] });

const PHONE = "StarterPlayer.StarterPlayerScripts.Controllers.PhoneController";
const ART = PHONE + ".AppArtwork";
const SHELF = "ServerScriptService.Services.ShelfService";
const fileOf = (p) => p.split(".").join("/") + ".luau";
const temp = () => mkdtempSync(join(tmpdir(), "sync-test-"));
const reply = (total, sources) => JSON.stringify({ total, sources }) + "\n";

// Feeds the replies in order and records every call.
function feed(...replies) {
  const calls = [];
  setGiacometti((args) => {
    calls.push({ args, code: args[0] === "run" ? readFileSync(args[1], "utf8") : null });
    if (args[0] === "push") {
      calls.at(-1).meta = JSON.parse(readFileSync(args[1] + ".gia", "utf8"));
      calls.at(-1).text = readFileSync(args[1], "utf8");
      return "OK\n";
    }
    const next = replies.shift();
    assert.ok(next !== undefined, "unexpected extra giacometti call");
    if (next instanceof Error) throw next;
    return next;
  });
  return calls;
}

function repoWith(...commits) {
  const repo = temp();
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...a], { encoding: "utf8" }).trim();
  git("init", "-q");
  const shas = commits.map((files) => {
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, fileOf(p))), { recursive: true });
      writeFileSync(join(repo, fileOf(p)), text);
    }
    git("add", "-A");
    git("commit", "-qm", "c");
    return git("rev-parse", "HEAD");
  });
  return { repo, shas };
}

test("pull writes nested scripts from several chunks", () => {
  const calls = feed(reply(3, { [SHELF]: "a\r\nb\r\n", [PHONE]: "phone" }), reply(3, { [ART]: "art é" }));
  const into = temp();
  assert.deepEqual(pull(into), [SHELF, PHONE, ART]);
  assert.equal(calls.length, 2);
  assert.match(calls[0].code, /for i = 1, #all/);
  assert.match(calls[1].code, /for i = 3, #all/);
  assert.equal(readFileSync(join(into, fileOf(SHELF)), "utf8"), "a\nb\n");
  assert.equal(JSON.parse(readFileSync(join(into, fileOf(SHELF) + ".gia"), "utf8")).source, "a\r\nb\r\n");
  assert.equal(readFileSync(join(into, fileOf(PHONE)), "utf8"), "phone");
  assert.equal(readFileSync(join(into, "StarterPlayer/StarterPlayerScripts/Controllers/PhoneController/AppArtwork.luau"), "utf8"), "art é");
});

test("a cut off reply halves the chunk and retries the same place", () => {
  const calls = feed('{"total":1,"sources":{"A.B":"xx', reply(1, { "A.B": "xx" }));
  assert.deepEqual([...dump(400000)], [["A.B", "xx"]]);
  assert.match(calls[1].code, /> 200000 then break/);
});

test("scripts changing between chunks is an error", () => {
  feed(reply(3, { "A.B": "1" }), reply(4, { "A.C": "2" }));
  assert.throws(() => dump(), /changed while/);
});

test("drift lists changed, Studio only and git only; ignores line ends and trailing blanks", () => {
  const { repo } = repoWith({ [SHELF]: "one\ntwo\n", [PHONE]: "old", [ART]: "é\n", "A.Gone": "g" });
  feed(reply(4, { [SHELF]: "one  \r\ntwo\r\n\r\n", [PHONE]: "new", [ART]: "é", "A.Fresh": "f" }));
  assert.deepEqual(drift("HEAD", repo), { changed: [fileOf(PHONE)], onlyStudio: ["A/Fresh.luau"], onlyGit: ["A/Gone.luau"] });
});

test("push writes unchanged scripts, reports stale, missing and added ones", () => {
  const { repo, shas } = repoWith({ [SHELF]: "base", [PHONE]: "base", "A.Gone": "base" }, { [SHELF]: "head\n", [PHONE]: "head", "A.Gone": "head", "A.New": "n" });
  const calls = feed(reply(2, { [SHELF]: "base\r\n", [PHONE]: "someone else" }));
  assert.deepEqual(push(shas[0], shas[1], repo), { pushed: [fileOf(SHELF)], already: [], failed: [], stale: ["A/Gone.luau", fileOf(PHONE)], skipped: ["A A/New.luau"] });
  const pushes = calls.filter((c) => c.args[0] === "push");
  assert.equal(pushes.length, 1);
  assert.deepEqual(pushes[0].meta, { path: SHELF, source: "base\r\n" });
  assert.equal(pushes[0].text, "head\n");
});

test("a failed push is reported with what was written; a rerun does not call that stale", () => {
  const { repo, shas } = repoWith({ "A.One": "base", "A.Three": "base", "A.Two": "base" }, { "A.One": "head", "A.Three": "head", "A.Two": "head" });
  const studio = { "A.One": "base", "A.Three": "base", "A.Two": "base" };
  let broken = true;
  setGiacometti((args) => {
    if (args[0] === "run") return reply(3, studio);
    const { path } = JSON.parse(readFileSync(args[1] + ".gia", "utf8"));
    if (broken && path === "A.Three") throw new Error("A.Three: SYNTAX bad");
    studio[path] = readFileSync(args[1], "utf8");
    return "OK\n";
  });
  assert.deepEqual(push(shas[0], shas[1], repo), { pushed: ["A/One.luau", "A/Two.luau"], already: [], failed: ["A/Three.luau: A.Three: SYNTAX bad"], stale: [], skipped: [] });
  broken = false;
  assert.deepEqual(push(shas[0], shas[1], repo), { pushed: ["A/Three.luau"], already: ["A/One.luau", "A/Two.luau"], failed: [], stale: [], skipped: [] });
});

test("a non-ASCII script name is compared and pushed like any other", () => {
  const name = "A.Caf\u00e9\u00a5";
  const { repo, shas } = repoWith({ [name]: "base" }, { [name]: "head" });
  feed(reply(1, { [name]: "head" }));
  assert.deepEqual(drift("HEAD", repo), { changed: [], onlyStudio: [], onlyGit: [] });
  const calls = feed(reply(1, { [name]: "base" }));
  assert.deepEqual(push(shas[0], shas[1], repo).pushed, [fileOf(name)]);
  assert.equal(calls[1].text, "head");
});

test("no Studio running is passed through", () => {
  feed(new Error("no Studio running. Use: giacometti start <placeId>"));
  assert.throws(() => pull(temp()), /^Error: no Studio running/);
});

test("a Luau error and a bad name are refused and nothing is written", () => {
  const into = temp();
  feed("ServerScriptService is not a valid member\n");
  assert.throws(() => pull(into), /did not return the scripts: ServerScriptService/);
  feed(JSON.stringify({ bad: ["ServerScriptService > a.b"] }) + "\n");
  assert.throws(() => pull(into), /cannot be mapped[\s\S]*a\.b/);
  assert.ok(!existsSync(join(into, "ServerScriptService")));
});

const LUAU = join(homedir(), ".aftman", "bin", "luau.exe");
// JSONEncode stand in: returns a tagged list the test can read back
const MOCK = `
local function enc(v)
  if type(v) == "number" then return tostring(v) end
  if type(v) == "string" then return '"' .. v:gsub('[%c"\\\\]', function(c) return string.format("\\\\u%04x", c:byte()) end) .. '"' end
  local out = {}
  if v[1] ~= nil then for _, x in v do table.insert(out, enc(x)) end return "[" .. table.concat(out, ",") .. "]" end
  for k, x in v do table.insert(out, enc(k) .. ":" .. enc(x)) end
  return "{" .. table.concat(out, ",") .. "}"
end
local game
local function node(name, class, source, kids)
  local n = { Name = name, Source = source, kids = kids or {} }
  for _, k in n.kids do k.Parent = n end
  function n:IsA() return class == "Script" end
  function n:FindFirstChild(c) for _, k in n.kids do if k.Name == c then return k end end return nil end
  function n:GetDescendants()
    local out = {}
    local function walk(x) for _, k in x.kids do table.insert(out, k) walk(k) end end
    walk(n)
    return out
  end
  return n
end
`;
function runLuau(tree, from, limit) {
  const file = join(temp(), "t.luau");
  writeFileSync(file, `${MOCK}
${tree}
game.GetService = function(_, s)
  if s == "HttpService" then return { JSONEncode = function(_, v) return enc(v) end } end
  if s ~= "ScriptEditorService" then return game:FindFirstChild(s) end
  return { GetEditorSource = function(_, d) return d.Source end }
end
print((function(game)
${dumpCode(from, limit, ["ServerScriptService", "ReplicatedStorage.Shared", "StarterPlayer", "StarterGui"])}
end)(game))`);
  return JSON.parse(execFileSync(LUAU, [file], { encoding: "utf8" }));
}
const treeOf = (scripts) => `local shared = node("Shared", "Folder")
local sss = node("ServerScriptService", "Folder", nil, { ${scripts} })
local sp = node("StarterPlayer", "Folder")
local sg = node("StarterGui", "Folder")
local rs = node("ReplicatedStorage", "Folder", nil, { shared })
game = node("game", "Folder", nil, { sss, rs, sp, sg })
game.ServerScriptService, game.StarterPlayer, game.StarterGui, game.ReplicatedStorage = sss, sp, sg, rs
rs.Shared = shared`;

test("the dump Luau chunks by size, sorts, includes child scripts and refuses bad names", { skip: !existsSync(LUAU) }, () => {
  const good = treeOf(`node("Phone", "Script", "12345", { node("Art", "Script", "1234567890") }), node("Zed", "Script", "z")`);
  assert.deepEqual(runLuau(good, 0, 15), { total: 3, sources: { "ServerScriptService.Phone": "12345", "ServerScriptService.Phone.Art": "1234567890" } });
  assert.deepEqual(runLuau(good, 2, 15), { total: 3, sources: { "ServerScriptService.Zed": "z" } });
  assert.deepEqual(Object.keys(runLuau(good, 0, 1).sources), ["ServerScriptService.Phone"]);
  const bad = treeOf(`node("a.b", "Script", ""), node("c/d", "Folder", nil, { node("E", "Script", "") }), node("F", "Script", ""), node("f", "Script", "")`);
  assert.deepEqual(runLuau(bad, 0, 100).bad, ["ServerScriptService > a.b", "ServerScriptService > c/d > E", "ServerScriptService.f (two scripts share this file name)"]);
});
