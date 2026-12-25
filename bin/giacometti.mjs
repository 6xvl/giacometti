#!/usr/bin/env node
// giacometti: a small command line over headless Roblox Studio, for LLM agents.
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve, dirname, basename, extname } from "node:path";
import { tmpdir } from "node:os";
import { connect, install, sleep, clean } from "../lib/mcp.mjs";
import * as luau from "../lib/luau.mjs";
import * as cloud from "../lib/cloud.mjs";
import { glb, unpack, box, colours } from "../lib/glb.mjs";
import * as view from "../lib/view.mjs";
import * as sync from "../lib/sync.mjs";

const HELP = `giacometti <command>   (paths: Workspace.Folder.Name, or with / when a name has a dot)
 start <placeId|file.rbxl> [--force]  open headless         status | save | close [--save]
 tree [path] [-d 2]            outline, repeats collapsed    info <path> [Prop...]
 find <name> [--class Part]    instances by name/class       grep <text> [--path p] [--pattern]
 lines <script> <from> [to]    numbered source lines
 pull <script>... [-o dir]     scripts to local files        push <file>...   write back, refuses if stale
 new <script> <file> [--class ModuleScript]
 run <file|-> | run -e '<luau>'   run Luau, print what it returns
 shot <name> x y z lx ly lz    picture from a camera         look <path> [--angles front,back,left,right,top,close]
 visible <path>... --views <file> | --from x,y,z,lookX,lookY,lookZ;...   which parts can be seen from there
      [--open <path,path>] [--gaps 0.7] [-o unseen.json]   works on a downloaded copy only, and repaints it
 mark <unseen.json> <Tag>      tag the parts a scan never saw, in the real place
 tool <name> ['<json>'|@file]  any other Studio tool         tools [name]
 export <path> [-o file.glb]   meshes, textures and bones to one file for Blender
 import <file|assetId> [parent] [--name n] [--onto MeshPart]   upload if it is a file, then place it
 upload <file> [--name n] [--group id | --user id]   fbx glb gltf rbxm png jpg mp3 ogg...; prints the asset id
 review [assetId...]           moderation state; without ids, every sound and picture in the open place
 download <placeId> [--version n] [-o file.rbxl]   a local copy to try things on
 versions <placeId>            newest saved and live versions
 publish <placeId> --version <n> [--to id,id] [--yes]   without --yes it only shows the plan
      [--attempts 3]           sends in all when Roblox says it is busy, 2 then 4... minutes apart; 1 turns it off
 restart <placeId>... [--yes]  close servers on an older version, in those places only
 sync pull [-o dir] | drift [ref] | push <base> [head]   [--repo dir] [--roots A,B.C]   (off until switched on)
      every script vs a git folder; push refuses scripts Studio changed since base
Options: --studio <id>  --max <chars> (default 6000; the rest goes to a file)
review, download, versions, publish, restart and upload need an Open Cloud key, not Studio.`;

const argv = process.argv.slice(2);
const opts = {};
const args = [];
const FLAGS = new Set(["--force", "--save", "--pattern", "--yes"]);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (FLAGS.has(a)) opts[a.slice(2)] = true;
  else if (a === "-d" || a === "-o" || a === "-e" || /^--[a-z]+$/.test(a)) opts[a.replace(/^-+/, "")] = argv[++i];
  else args.push(a);
}
const command = args.shift();
const home = join(tmpdir(), "giacometti");
mkdirSync(home, { recursive: true });

function print(text) {
  const max = Number(opts.max ?? 6000);
  if (text.length <= max) return console.log(text);
  const file = join(home, `out-${Date.now()}.txt`);
  writeFileSync(file, text);
  console.log(`${text.slice(0, max)}\n... ${text.length - max} more characters in ${file}`);
}

const need = (value, what) => {
  if (value === undefined) throw new Error(`missing ${what}. Run giacometti with no arguments for usage.`);
  return value;
};

let mcp;
let studio;
async function attach() {
  mcp = await connect();
  const match = opts.studio ? (s) => s.id === opts.studio : (s) => s.headless;
  const { hit, all } = await mcp.find(match);
  if (hit) return (studio = hit.id);
  if (!opts.studio && all.length === 1) return (studio = all[0].id);
  throw new Error(all.length ? `no headless Studio. Open: ${all.map((s) => `${s.id} ${s.name}`).join("; ")}. Use --studio <id>.` : "no Studio running. Use: giacometti start <placeId>");
}

async function exec(code) {
  const { text } = await mcp.call("execute_luau", { studio_id: studio, datamodel_type: "Edit", code });
  return text;
}

/** Like exec, for JSON: a Luau error comes back as text, so say it plainly. */
async function data(code) {
  const text = await exec(code);
  if (!text.startsWith("{")) throw new Error(clean(text));
  return text;
}

const CHUNK = 24000;
async function source(path) {
  const parts = [];
  let total = 0;
  let got = 0;
  do {
    const text = await exec(luau.chunk(path, got, CHUNK));
    const at = text.indexOf(":");
    const size = Number(text.slice(0, at));
    if (!Number.isFinite(size)) throw new Error(clean(text));
    total = size;
    const piece = Buffer.from(text.slice(at + 1), "base64");
    parts.push(piece);
    got += piece.length;
    if (!piece.length) break;
  } while (got < total);
  if (got !== total) throw new Error(`read ${got} of ${total} bytes of ${path}`);
  return Buffer.concat(parts).toString("utf8");
}

const meta = (file) => file + ".gia";

async function capture(name, position, target) {
  const { text, images } = await mcp.call("screen_capture", {
    studio_id: studio, datamodel_type: "Edit", capture_id: name, camera_position: position, look_at_position: target,
  });
  if (!images.length) throw new Error(text || "no picture returned");
  const file = resolve(opts.o ?? home, `${name}.${images[0].mimeType.includes("png") ? "png" : "jpg"}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(images[0].data, "base64"));
  return file;
}

// One contact sheet costs an agent far less than five full pictures. Needs Python with Pillow.
function sheet(files, names, out) {
  const script = `
import sys
from PIL import Image, ImageDraw
out, pairs = sys.argv[1], sys.argv[2:]
files, names = pairs[::2], pairs[1::2]
cols = 3 if len(files) > 4 else max(1, min(2, len(files)))
w, h = 640, 360
page = Image.new("RGB", (cols * w, -(-len(files) // cols) * h))
for i, (f, n) in enumerate(zip(files, names)):
    im = Image.open(f).convert("RGB"); im.thumbnail((w, h))
    at = ((i % cols) * w, (i // cols) * h)
    page.paste(im, at); ImageDraw.Draw(page).text((at[0] + 8, at[1] + 6), n, fill=(255, 255, 0))
page.save(out, quality=85)
`;
  for (const python of ["python", "python3"]) {
    try {
      execFileSync(python, ["-I", "-c", script, out, ...files.flatMap((f, i) => [f, names[i]])], { stdio: "ignore" });
      return out;
    } catch { /* try the next one */ }
  }
  return null;
}

// A local place file touches no account session, so none of the checks below apply to it.
async function startFile(file) {
  if (!existsSync(file)) throw new Error(`no such file: ${file}`);
  mcp = await connect();
  const { hit: open } = await mcp.find((s) => s.headless, 1500);
  if (open) throw new Error(`a headless Studio is already running (${open.name}). Close it first.`);
  spawn(install().studio, ["--headless", "-localPlaceFile", file], { cwd: install().dir, detached: true, stdio: "ignore" }).unref();
  const { hit } = await mcp.find((s) => s.headless, 90000);
  if (!hit) throw new Error("Studio did not report in within 90 s" + (mcp.lastError ? `. Bridge said: ${mcp.lastError}` : ""));
  print(`ready ${hit.id} ${file}`);
}

async function start() {
  const target = need(args[0], "placeId or place file");
  if (/\.rbxlx?$/i.test(target)) return startFile(resolve(target));
  const place = Number(target);
  mcp = await connect();
  const { all } = await mcp.find((s) => s.placeId === place, 2500);
  const open = all.find((s) => s.placeId === place);
  if (open?.headless) return print(`already running ${open.id}`);
  if (open && !opts.force) throw new Error("that place is open in a Studio window. Starting headless would disconnect it. Close it first, or --force.");
  if (!opts.force && process.platform === "win32") {
    const running = execFileSync("tasklist", ["/FI", "IMAGENAME eq RobloxStudioBeta.exe", "/NH"]).toString();
    if (running.includes("RobloxStudioBeta.exe") && !all.length)
      throw new Error("a Studio is running that does not report its place. If it has this place open, headless would disconnect it. Check, then --force.");
  }
  spawn(install().studio, ["--headless", "-placeId", String(place)], { cwd: install().dir, detached: true, stdio: "ignore" }).unref();
  const { hit } = await mcp.find((s) => s.headless && s.placeId === place, 90000);
  if (!hit) throw new Error("Studio did not report in within 90 s (signed in? headless available on this channel?)" + (mcp.lastError ? ` Bridge said: ${mcp.lastError}` : ""));
  for (let i = 0; i < 60; i++) {
    try {
      const { text } = await mcp.call("execute_luau", { studio_id: hit.id, datamodel_type: "Edit", code: "return #workspace:GetChildren()" });
      if (Number(text) > 0) break;
    } catch { /* still loading */ }
    await sleep(500);
  }
  print(`ready ${hit.id} place ${place}`);
}

const placeId = (value, what = "placeId") => {
  if (!/^\d+$/.test(need(value, what))) throw new Error(`${value} is not a place id`);
  return value;
};
const when = (v) => `version ${v.version}${v.at ? ` (${v.at.slice(0, 16).replace("T", " ")} UTC)` : ""}`;

/** Who should own an upload: as told, else the owner of the open place. */
async function creator() {
  if (opts.group) return { groupId: String(opts.group) };
  if (opts.user) return { userId: String(opts.user) };
  try {
    if (!studio) await attach();
    const [kind, id] = (await exec(luau.owner())).split(" ");
    if (Number(id) > 0) return kind === "Group" ? { groupId: id } : { userId: id };
  } catch { /* no Studio to ask */ }
  throw new Error("say who owns it: --group <id> or --user <id>");
}

async function send(file) {
  const name = opts.name ?? basename(file, extname(file));
  const who = await creator();
  const made = await cloud.upload(file, name, who);
  print(`uploaded ${made.id} ${made.type} "${name}" for ${who.groupId ? "group " + who.groupId : "user " + who.userId}, moderation: ${made.moderation}`);
  return made;
}

const commands = {
  start,
  async versions() {
    const all = await cloud.versions(placeId(args[0]));
    const live = all.find((v) => v.published);
    print([`newest ${when(all[0])}${all[0].published ? ", live" : ""}`, live ? `live   ${when(live)}` : "never published"].join("\n"));
  },
  async publish() {
    const from = placeId(args[0]);
    const version = Number(need(opts.version, "--version (see giacometti versions)"));
    const to = (opts.to ?? from).split(",").map((id) => placeId(id.trim(), "place in --to"));
    if (new Set(to).size !== to.length) throw new Error("--to names a place twice");
    const attempts = Number(opts.attempts ?? 3);
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 5) throw new Error("--attempts is a whole number from 1 to 5. 1 means never try again.");
    const newest = (await cloud.versions(from))[0];
    if (newest.version !== version && !opts.force) throw new Error(`the newest save of ${from} is ${when(newest)}, not ${version}. Someone may have saved since. Check, then use that number, or --force for the older one.`);
    const plan = [`publish ${from} version ${version} to:`], seen = new Map([[from, newest.version]]);
    for (const place of to) {
      const all = place === from ? null : await cloud.versions(place);
      const live = (all ?? (await cloud.versions(from))).find((v) => v.published);
      if (all && !all[0].published && !opts.force) throw new Error(`${place} has its own unpublished save, ${when(all[0])}, which this would bury. Check, then --force.`);
      if (all) seen.set(place, all[0].version);
      plan.push(` ${place} "${(await cloud.describe(place)).displayName}", live now: ${live ? when(live) : "nothing"}`);
    }
    if (!opts.yes) return print(plan.join("\n") + "\nNothing published. Players get this the moment it runs: add --yes only when the user said to publish.");
    const bytes = await cloud.download(from, version);
    if (bytes.subarray(0, 7).toString() !== "<roblox") throw new Error("the downloaded version is not a place file");
    for (const place of to) print(`published ${place} as version ${await cloud.publish(place, bytes, { attempts, log: print, seen: seen.get(place) })}, live file verified`);
  },
  async restart() {
    placeId(args[0]);
    const places = args.map((id) => placeId(id));
    if (!opts.yes) return print(`would close older servers in: ${places.join(", ")}. Players there are disconnected. Add --yes only when the user said to restart.`);
    await cloud.restart(places);
    print(`restart accepted for ${places.join(", ")}`);
  },
  async upload() {
    await send(resolve(need(args[0], "file")));
  },
  async review() {
    let where = new Map();
    let ids = args;
    for (const id of ids) if (!/^\d+$/.test(id)) throw new Error(`${id} is not an asset id`);
    if (!ids.length) {
      await attach();
      where = new Map((await exec(luau.assets())).split("\n").filter(Boolean).map((line) => [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1)]));
      ids = [...where.keys()];
      if (ids.some((id) => !/^\d+$/.test(id))) throw new Error([...where].join(" ").slice(0, 300));
    }
    const all = await cloud.review(ids);
    const bad = all.filter((a) => a.state !== "Approved");
    print([...bad.sort((a, b) => a.state.localeCompare(b.state)).map((a) => `${a.state} ${a.id} "${a.name}"${where.has(a.id) ? ` in ${where.get(a.id)}` : ""}`),
      `${all.length - bad.length} of ${all.length} approved`].join("\n"));
    if (bad.length) process.exitCode = 1;
  },
  async import() {
    const what = need(args[0], "file or asset id");
    await attach();
    const known = /^\d+$/.test(what);
    const made = known ? { id: Number(what), type: "Model" } : await send(resolve(what));
    if (made.type !== "Model") throw new Error(`${made.id} is uploaded, but only models can be placed. Put the id in a property instead.`);
    const code = opts.onto ? luau.onto(made.id, opts.onto) : luau.insert(made.id, args[1] ?? "Workspace", opts.name ?? (known ? `Asset ${what}` : basename(what, extname(what))), /\.glb$/i.test(what) ? colours(readFileSync(resolve(what))) : []);
    // A fresh upload can take a moment before Studio may load it.
    for (let i = 0; ; i++) {
      try { return print(await exec(code)); }
      catch (error) {
        if (known || i >= 5 || !/not found|not trusted|not approved|permission|HTTP|load/i.test(error.message)) throw new Error(`${error.message} (asset ${made.id})`);
        await sleep(4000);
      }
    }
  },
  async export() {
    const path = need(args[0], "path");
    const file = resolve(opts.o ?? `${path.split(/[./]/).pop().replace(/[<>:"|?*\\]/g, "_")}.glb`);
    if (extname(file).toLowerCase() !== ".glb") throw new Error("export writes .glb; name the file that way");
    if (existsSync(file) && !opts.force) throw new Error(`${file} exists; --force to replace it`);
    await attach();
    const list = JSON.parse(await data(luau.meshList(path, 400)));
    const meshes = new Map(), images = new Map(), missing = [];
    try {
      for (const [i, part] of list.parts.entries()) {
        if (meshes.has(part.mesh)) continue;
        if (part.box) { meshes.set(part.mesh, box(part.size)); continue; }
        try {
          const head = JSON.parse(await data(luau.meshOpen(i + 1)));
          const pieces = [];
          for (let at = 0; at < head.bytes; at += CHUNK) pieces.push(Buffer.from(await exec(luau.meshChunk(at, CHUNK)), "base64"));
          const bytes = Buffer.concat(pieces);
          if (bytes.length !== head.bytes) throw new Error(`read ${bytes.length} of ${head.bytes} bytes`);
          meshes.set(part.mesh, unpack(head, bytes));
        } catch (error) { meshes.set(part.mesh, null); missing.push(`${part.name}: ${clean(error.message).slice(0, 120)}`); }
      }
    } finally { await exec(luau.meshDone()).catch(() => {}); }
    const parts = list.parts.filter((p) => meshes.get(p.mesh));
    if (!parts.length) throw new Error(`nothing readable. ${missing.join("; ")}`);
    for (const id of new Set(parts.map((p) => p.texture).filter(Boolean))) {
      try {
        const bytes = await cloud.download(id);
        if (bytes[0] !== 0x89 && bytes[0] !== 0xff) throw new Error("not a png or jpeg");
        images.set(id, bytes);
      } catch (error) { missing.push(`texture ${id}: ${error.message.slice(0, 120)}`); }
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, glb(parts, meshes, images));
    const bones = Math.max(...parts.map((p) => meshes.get(p.mesh).bones.length));
    print([`${file}  ${parts.length} parts, ${parts.reduce((n, p) => n + meshes.get(p.mesh).triangles, 0)} triangles, ${images.size} textures${bones ? `, ${bones} bones` : ""}`,
      ...missing.map((m) => `left out ${m}`), ...(list.skipped.length ? [`left out ${list.skipped.length} parts that are not meshes or blocks: ${list.skipped.slice(0, 8).join(", ")}`] : [])].join("\n"));
  },
  async status() {
    mcp = await connect();
    const { all } = await mcp.find((s) => s.headless, 2500);
    print(all.length ? all.map((s) => `${s.id} ${s.headless ? "headless" : "window"} ${s.mode} ${s.name}`).join("\n") : "no Studio running");
  },
  async save() {
    await attach();
    print((await mcp.call("save_place", { studio_id: studio })).text);
  },
  async close() {
    await attach();
    if (opts.save) print((await mcp.call("save_place", { studio_id: studio })).text);
    print((await mcp.call("close_place", { studio_id: studio })).text || "closed");
  },
  async tree() {
    await attach();
    print(await exec(luau.tree(args[0] ?? "", Number(opts.d ?? (args[0] ? 2 : 1)), 300)));
  },
  async info() {
    const path = need(args[0], "path");
    await attach();
    print(await exec(luau.info(path, args.slice(1))));
  },
  async find() {
    if (!args[0] && !opts.class) need(undefined, "name or --class");
    await attach();
    print(await exec(luau.locate(args[0] ?? "", opts.class ?? "", 60)));
  },
  async grep() {
    const needle = need(args[0], "text");
    await attach();
    print(await exec(luau.grep(needle, !!opts.pattern, opts.path ?? "", 80)));
  },
  async lines() {
    const path = need(args[0], "script");
    const from = Number(need(args[1], "first line"));
    await attach();
    print(await exec(luau.lines(path, from, Number(args[2] ?? from + 40))));
  },
  async pull() {
    need(args[0], "script");
    await attach();
    const dir = resolve(opts.o ?? ".");
    mkdirSync(dir, { recursive: true });
    for (const path of args) {
      const text = await source(path);
      let name = path.split(/[./]/).pop().replace(/[<>:"|?*\\]/g, "_");
      // Never write over a file that belongs to a different script, or one with unpushed edits.
      for (let n = 2; ; n++) {
        const file = join(dir, `${name}.luau`);
        if (!existsSync(file)) break;
        if (existsSync(meta(file))) {
          const was = JSON.parse(readFileSync(meta(file), "utf8"));
          if (was.path === path) {
            if (readFileSync(file, "utf8") !== was.source.replace(/\r\n/g, "\n") && !opts.force)
              throw new Error(`${file} has edits that were not pushed. Push it, or pull --force to drop them.`);
            break;
          }
        }
        name = `${name.replace(/~\d+$/, "")}~${n}`;
      }
      const file = join(dir, `${name}.luau`);
      writeFileSync(file, text.replace(/\r\n/g, "\n"));
      writeFileSync(meta(file), JSON.stringify({ path, source: text }));
      print(`${file}  ${text.split("\n").length} lines`);
    }
  },
  async push() {
    need(args[0], "file");
    await attach();
    for (const file of args.map((f) => resolve(f))) {
      if (!existsSync(meta(file))) throw new Error(`${file} was not pulled. Use: giacometti new <script> <file>`);
      const was = JSON.parse(readFileSync(meta(file), "utf8"));
      let next = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
      if (was.source.includes("\r\n")) next = next.replace(/\n/g, "\r\n");
      if (next === was.source) { print(`unchanged ${was.path}`); continue; }
      const result = await exec(luau.put(was.path, was.source, next));
      if (!result.startsWith("OK")) throw new Error(`${was.path}: ${result}`);
      writeFileSync(meta(file), JSON.stringify({ path: was.path, source: next }));
      print(result);
    }
  },
  async new() {
    const path = need(args[0], "script path");
    const file = resolve(need(args[1], "file"));
    await attach();
    const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    const result = await exec(luau.put(path, null, text, opts.class ?? "ModuleScript"));
    if (!result.startsWith("OK")) throw new Error(result);
    writeFileSync(meta(file), JSON.stringify({ path, source: text }));
    print(result);
  },
  async run() {
    const code = opts.e ?? readFileSync(need(args[0], "file, - or -e") === "-" ? 0 : args[0], "utf8");
    await attach();
    print(await exec(code));
  },
  async shot() {
    const name = need(args[0], "name");
    const n = args.slice(1).map(Number);
    if (n.length !== 6 || n.some((v) => !Number.isFinite(v))) throw new Error("shot needs: name x y z lookX lookY lookZ");
    await attach();
    print(await capture(name, n.slice(0, 3), n.slice(3)));
  },
  async visible() {
    need(args[0], "path");
    const from = view.views(opts.views ? readFileSync(opts.views, "utf8") : opts.from ?? "");
    const gaps = Number(opts.gaps ?? 1);
    if (!(gaps > 0 && gaps <= 1)) throw new Error("--gaps is a size from 0 to 1, such as 0.7");
    await attach();
    const started = await exec(luau.scanStart(args, opts.open?.split(",") ?? []));
    if (!/^\d+$/.test(started)) throw new Error(clean(started));
    const total = Number(started);
    const digits = view.digits(total);
    const seen = new Set();
    const keep = opts.o;
    delete opts.o; // capture() would put the pictures there
    for (const scale of new Set([1, gaps])) {
      const files = from.map(() => []);
      for (let d = 0; d < digits; d++) {
        await exec(luau.scanPaint(d, scale));
        for (const [i, v] of from.entries()) files[i].push(await capture(`scan-${i}-${d}`, v.slice(0, 3), v.slice(3)));
      }
      for (const n of view.decode(files.flat(), digits)) if (n <= total) seen.add(n);
    }
    const text = await exec(luau.scanUnseen([...seen]));
    if (!text.startsWith("UNSEEN")) throw new Error(clean(text));
    const unseen = text.split("\n").slice(1).filter(Boolean);
    const out = resolve(keep ?? join(home, `unseen-${Date.now()}.json`));
    writeFileSync(out, JSON.stringify({ paths: args, views: from, unseen }, null, 1));
    print(`${total - unseen.length} of ${total} parts can be seen from ${from.length} view${from.length > 1 ? "s" : ""}, ${unseen.length} never\n${out}\nThis copy is repainted now: close it.`);
  },
  async mark() {
    const { paths, unseen } = JSON.parse(readFileSync(need(args[0], "unseen.json"), "utf8"));
    const tag = need(args[1], "tag");
    await attach();
    const text = await exec(luau.mark(paths, unseen, tag));
    if (!text.startsWith("OK")) throw new Error(clean(text));
    print(text);
  },
  async download() {
    const id = placeId(args[0]);
    const version = opts.version ?? (await cloud.versions(id))[0].version;
    const file = resolve(opts.o ?? `${id}-v${version}.rbxl`);
    if (existsSync(file) && !opts.force) throw new Error(`${file} exists. Pick another -o, or --force.`);
    writeFileSync(file, await cloud.download(id, version));
    print(file);
  },
  async look() {
    const path = need(args[0], "path");
    await attach();
    const v = (await exec(luau.bounds(path))).split(" ").map(Number);
    if (v.length !== 10 || v.some((x) => !Number.isFinite(x))) throw new Error(v.join(" "));
    const [cx, cy, cz, radius, lx, ly, lz, rx, ry, rz] = v;
    const centre = [cx, cy, cz];
    // Field of view is 70 degrees, so radius / sin(35) just fits the object.
    const far = Math.max(radius, 0.5) * 1.8;
    const ways = {
      front: [[lx, ly, lz], 1], back: [[-lx, -ly, -lz], 1], right: [[rx, ry, rz], 1], left: [[-rx, -ry, -rz], 1],
      top: [[lx * 0.05, 1, lz * 0.05], 1], close: [[lx + rx * 0.6, 0.45, lz + rz * 0.6], 0.82],
    };
    const wanted = (opts.angles ?? "front,back,left,right,top,close").split(",");
    const files = [];
    const tag = path.split(/[./]/).pop().replace(/\W+/g, "_");
    for (const angle of wanted) {
      const [dir, scale] = ways[angle] ?? need(undefined, `known angle (${Object.keys(ways)})`);
      const length = Math.hypot(...dir);
      const position = centre.map((c, i) => c + (dir[i] / length) * far * scale + (i === 1 && angle !== "top" ? far * 0.2 * scale : 0));
      files.push(await capture(`${tag}-${angle}`, position, centre));
    }
    const out = files.length > 1 && sheet(files, wanted, resolve(opts.o ?? home, `${tag}-sheet.jpg`));
    print(out || files.join("\n"));
  },
  async tools() {
    mcp = await connect();
    const all = await mcp.tools();
    if (!args[0]) return print(all.map((t) => t.name).join(" "));
    const tool = all.find((t) => t.name === args[0]) ?? need(undefined, "known tool name");
    const fields = Object.entries(tool.inputSchema.properties ?? {}).map(([k, v]) => {
      const required = tool.inputSchema.required?.includes(k) ? "*" : "";
      return `  ${k}${required}: ${v.type ?? "any"}${v.enum ? ` ${v.enum.join("|")}` : ""} - ${(v.description ?? "").slice(0, 140)}`;
    });
    print(`${tool.name}: ${(tool.description ?? "").slice(0, 600)}\n${fields.join("\n")}`);
  },
  // Off by default: whole-place pulls and pushes are for people who keep the scripts in git.
  async sync() {
    if (!sync.enabled()) throw new Error('sync is off. Turn it on with "sync": true in ~/.giacometti.json, or GIACOMETTI_SYNC=1');
    const what = need(args[0], "pull, drift or push");
    sync.configure({ roots: opts.roots?.split(",").map((r) => r.trim()).filter(Boolean), studio: opts.studio });
    const repo = resolve(opts.repo ?? ".");
    if (what === "pull") {
      const into = resolve(opts.o ?? repo);
      return print(`pulled ${sync.pull(into).length} scripts into ${into}`);
    }
    if (what === "drift") {
      const r = sync.drift(args[1] ?? "HEAD", repo);
      if (r.changed.length + r.onlyStudio.length + r.onlyGit.length) process.exitCode = 1;
      return print(JSON.stringify(r, null, 1));
    }
    if (what === "push") {
      const r = sync.push(need(args[1], "base commit"), args[2] ?? "HEAD", repo);
      if (r.failed.length || r.stale.length || r.skipped.length) process.exitCode = 1;
      return print(JSON.stringify(r, null, 1));
    }
    throw new Error(`unknown sync step ${what}: use pull, drift or push`);
  },
  async tool() {
    const name = need(args[0], "tool name");
    const raw = args[1] ?? "{}";
    const input = JSON.parse(raw.startsWith("@") ? readFileSync(raw.slice(1), "utf8") : raw);
    if (name === "publish" || /publish/i.test(name)) throw new Error("use: giacometti publish <placeId> --version <n>");
    await attach();
    const { text, images } = await mcp.call(name, { studio_id: studio, ...input });
    if (text) print(clean(text));
    images.forEach((image, i) => {
      const file = resolve(opts.o ?? home, `${name}-${Date.now()}-${i}.${image.mimeType.includes("png") ? "png" : "jpg"}`);
      writeFileSync(file, Buffer.from(image.data, "base64"));
      print(file);
    });
  },
};

try {
  if (!command || command === "help" || opts.help) console.log(HELP);
  else if (!commands[command]) throw new Error(`unknown command ${command}\n${HELP}`);
  else await commands[command]();
} catch (error) {
  console.error(`error: ${clean(error.message)}`);
  process.exitCode = 1;
} finally {
  mcp?.close();
}
