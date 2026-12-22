// node test/live.mjs : end-to-end check against a running headless Studio.
// Makes a throwaway ModuleScript and Part, removes them at the end, and never saves.
// Use an empty or test place: in Team Create the two show up for collaborators while it runs.
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdtempSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/giacometti.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "giacometti-test-"));
const run = (...args) => {
  try { return execFileSync(process.execPath, [cli, ...args], { stdio: "pipe", maxBuffer: 5e7 }).toString().trim(); }
  catch (e) { return "FAILED " + (e.stderr.toString() || e.stdout.toString()).trim(); }
};
let failed = 0;
const check = (name, ok, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}`); if (!ok) { failed++; console.log("     " + String(got).slice(0, 300)); } };

const path = "ServerStorage.GiacomettiTest";
const file = join(dir, "first.luau");
// Larger than one read piece, with non-ASCII text and long-bracket closers inside.
const body = "-- 한글 ]] ]=] ₩\n" + Array.from({ length: 1500 }, (_, i) => `local v${i % 190} = "line ${i} of the test"`).join("\n") + "\nreturn 1\n";
writeFileSync(file, body);
try {
  let r = run("new", path, file);
  check("new script", r.startsWith("OK"), r);
  r = run("new", path, file);
  check("new refuses an existing name", r.includes("EXISTS"), r);
  r = run("pull", path, "-o", dir);
  const pulled = join(dir, "GiacomettiTest.luau");
  check("pull is byte exact", readFileSync(pulled, "utf8") === body, r);
  writeFileSync(pulled, body.replace("return 1", "return 2"));
  r = run("pull", path, "-o", dir);
  check("pull keeps unpushed edits", r.includes("not pushed"), r);
  r = run("push", pulled);
  check("push writes the edit", r.startsWith("OK"), r);
  r = run("run", "-e", `return require(game.${path})`);
  check("run returns the new value", r === "2", r);
  writeFileSync(pulled, "return (");
  r = run("push", pulled);
  check("push refuses a syntax error", r.includes("SYNTAX"), r);
  run("run", "-e", `game:GetService("ScriptEditorService"):UpdateSourceAsync(game.${path}, function() return "return 3" end)`);
  writeFileSync(pulled, "return 4\n");
  r = run("push", pulled);
  check("push refuses a stale copy", r.includes("STALE"), r);
  r = run("lines", path, "1");
  check("lines numbers the source", r.includes("1 return 3"), r);
  r = run("grep", "return 3", "--path", path);
  check("grep finds it", r.includes("1: return 3"), r);
  r = run("info", "ServerStorage.Nope");
  check("a wrong path says what is missing", r === "FAILED error: no 'Nope' in ServerStorage", r);
  r = run("run", "-e", "return string.rep('x', 9000)", "--max", "100");
  check("long output goes to a file", r.length < 300 && r.includes("more characters in"), r);
  r = run("shot", "test", "0", "30", "0", "0", "0", "10", "-o", dir);
  check("shot saves a picture", !r.startsWith("FAILED") && statSync(r).size > 1000, r);
  run("run", "-e", `local p = Instance.new("Part") p.Name = "GiacomettiTestPart" p.Anchored = true p.Position = Vector3.new(0, 40, 0) p.Size = Vector3.new(4, 2, 1) p.Parent = workspace`);
  r = run("look", "Workspace.GiacomettiTestPart", "-o", dir);
  check("look makes one sheet", r.endsWith("sheet.jpg") && statSync(r).size > 1000, r);
  r = run("run", "-e", `local s = Instance.new("Sound") s.Name = "GiacomettiTestSound" s.SoundId = "rbxassetid://9112857056" s.Parent = workspace.GiacomettiTestPart return "ok"`);
  if (process.env.TEST_KEY) {
    r = run("review", "--max", "200000");
    check("review reads the ids in the open place", /\d+ of \d+ approved/.test(r), r);
  }
  // Meshes: a block needs no upload and no key. Pass a mesh asset id you own as TEST_MESH to check import too.
  const glbFile = join(dir, "part.glb");
  r = run("export", "Workspace.GiacomettiTestPart", "-o", glbFile);
  const made = r.startsWith("FAILED") ? null : readFileSync(glbFile);
  check("export writes a whole glb", made?.toString("latin1", 0, 4) === "glTF" && made.readUInt32LE(8) === made.length && r.includes("12 triangles"), r);
  r = run("export", "Workspace.GiacomettiTestPart", "-o", glbFile);
  check("export keeps an existing file", r.includes("--force"), r);
  if (process.env.TEST_MESH) {
    r = run("import", process.env.TEST_MESH, "ServerStorage", "--name", "GiacomettiTestMesh");
    check("import places a mesh", r.startsWith("OK ServerStorage.GiacomettiTestMesh"), r);
    run("run", "-e", `local p = game.ServerStorage.GiacomettiTestMesh p.TextureID = "rbxassetid://1" p.Size = Vector3.new(1, 2, 3)`);
    r = run("import", process.env.TEST_MESH, "--onto", "ServerStorage.GiacomettiTestMesh");
    check("import --onto swaps the mesh", r.startsWith("OK"), r);
    r = run("info", "ServerStorage.GiacomettiTestMesh", "TextureID", "Size");
    check("--onto keeps texture and size", r.includes("TextureID=rbxassetid://1") && r.includes("Size=1,2,3"), r);
  }
  const unseen = join(dir, "unseen.json");
  writeFileSync(unseen, JSON.stringify({ paths: ["Workspace.GiacomettiTestPart"], unseen: ["GiacomettiTestPart;0.00;40.00;0.00", "Gone;1.00;2.00;3.00"] }));
  r = run("mark", unseen, "GiacomettiTestTag");
  check("mark tags the listed part and counts the missing one", r.includes("tagged 1 of 1") && r.includes("1 listed parts not found"), r);
  writeFileSync(unseen, JSON.stringify({ paths: ["Workspace.GiacomettiTestPart"], unseen: [] }));
  r = run("mark", unseen, "GiacomettiTestTag");
  check("mark takes the tag off what is seen again", r.includes("tagged 0 of 1") && r.includes("removed from 1"), r);
  // A scan repaints everything, so it is only tried where it must refuse. TEST_SCAN=1 runs it for real and leaves the open copy black.
  const local = run("run", "-e", "return tostring(game.PlaceId == 0)") === "true";
  if (!local) {
    r = run("visible", "Workspace.GiacomettiTestPart", "--from", "0,40,20,0,40,0");
    check("visible refuses a real place", r.includes("real place"), r);
  } else if (process.env.TEST_SCAN) {
    run("run", "-e", `local w = workspace.GiacomettiTestPart:Clone() w.Name = "GiacomettiTestWall" w.Size = Vector3.new(30, 30, 1) w.Position = Vector3.new(0, 40, -10) w.Parent = workspace local b = w:Clone() b.Name = "GiacomettiTestPart2" b.Size = Vector3.one * 4 b.Position = Vector3.new(0, 40, -20) b.Parent = workspace`);
    r = run("visible", "Workspace.GiacomettiTestPart", "Workspace.GiacomettiTestWall", "Workspace.GiacomettiTestPart2", "--from", "0,40,20,0,40,0", "-o", unseen);
    const hidden = JSON.parse(readFileSync(unseen, "utf8")).unseen;
    check("visible finds only the part behind the wall unseen", r.startsWith("2 of 3") && hidden.length === 1 && hidden[0].startsWith("GiacomettiTestPart2;"), r);
  }
  r = run("tools", "screen_capture");
  check("tools describes one tool", r.includes("camera_position") && r.length < 2000, r);
  r = run("tool", "get_studio_state");
  check("tool passes through", !r.startsWith("FAILED"), r);
} finally {
  run("run", "-e", `local m = game.ServerStorage:FindFirstChild("GiacomettiTest") if m then m:Destroy() end local p = workspace:FindFirstChild("GiacomettiTestPart") if p then p:Destroy() end local q = game.ServerStorage:FindFirstChild("GiacomettiTestMesh") if q then q:Destroy() end`);
}
console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;
