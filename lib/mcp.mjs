// Minimal client for Roblox's own StudioMCP (JSON-RPC over stdio, one object per line).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const WIN = process.platform === "win32";

/** Folder holding Studio and StudioMCP: GIACOMETTI_DIR, else the installed build with the highest version. */
export function install() {
  const studio = WIN ? "RobloxStudioBeta.exe" : "RobloxStudio";
  const proxy = WIN ? "StudioMCP.exe" : "StudioMCP";
  const dirs = [];
  if (process.env.GIACOMETTI_DIR) dirs.push(process.env.GIACOMETTI_DIR);
  else if (WIN) {
    for (const root of [process.env["ProgramFiles"], process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]) {
      const versions = root && join(root, "Roblox", "Versions");
      if (versions && existsSync(versions)) for (const v of readdirSync(versions)) dirs.push(join(versions, v));
    }
  } else dirs.push("/Applications/RobloxStudio.app/Contents/MacOS");
  const found = dirs.filter((d) => existsSync(join(d, studio)) && existsSync(join(d, proxy)));
  if (!found.length) throw new Error("No Studio install with StudioMCP found. Set GIACOMETTI_DIR.");
  // Newest version number first. An installer can rewrite an older build after a newer one,
  // so file dates alone may pick the wrong build; they only break ties.
  const version = versions(found.map((d) => join(d, studio)));
  const rank = (d) => version.get(join(d, studio)) || [];
  found.sort((a, b) => compare(rank(b), rank(a)) || statSync(join(b, studio)).mtimeMs - statSync(join(a, studio)).mtimeMs);
  return { dir: found[0], studio: join(found[0], studio), proxy: join(found[0], proxy) };
}

/** File version of each program, as numbers. Windows only; empty where it cannot be read. */
function versions(files) {
  const out = new Map();
  if (!WIN || files.length < 2) return out;
  try {
    const script = "$env:GIACOMETTI_FILES -split '\\|' | % { (Get-Item -LiteralPath $_).VersionInfo.FileVersion }";
    const env = { ...process.env, GIACOMETTI_FILES: files.join("|") };
    const lines = execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", env }).split(/\r?\n/);
    files.forEach((f, i) => {
      const parts = (lines[i] || "").match(/\d+/g);
      if (parts) out.set(f, parts.map(Number));
    });
  } catch { /* fall back to file dates */ }
  return out;
}

function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0);
  return 0;
}

export const sleep =(ms) => new Promise((r) => setTimeout(r, ms));

export async function connect() {
  const child = spawn(install().proxy, [], { stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map();
  let buffer = "";
  let id = 0;
  const fail = (error) => {
    for (const w of waiting.values()) w.reject(error);
    waiting.clear();
  };
  child.on("error", fail);
  child.on("exit", () => fail(new Error("StudioMCP exited")));
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      const w = waiting.get(message.id);
      if (!w || message.method) continue;
      waiting.delete(message.id);
      if (message.error) w.reject(new Error(message.error.message));
      else w.resolve(message.result);
    }
  });
  const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  const request = (method, params, timeout = 120000) =>
    new Promise((resolve, reject) => {
      const mine = ++id;
      const timer = setTimeout(() => { waiting.delete(mine); reject(new Error(`${method} timed out`)); }, timeout);
      waiting.set(mine, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      send({ id: mine, method, params });
    });
  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "giacometti", version: "0.2.0" } });
  send({ method: "notifications/initialized" });

  const api = {
    tools: async () => (await request("tools/list", {})).tools,
    /** Returns { text, images: [{ data, mimeType }] }; throws on a tool error. */
    async call(name, args = {}, timeout) {
      const result = await request("tools/call", { name, arguments: args }, timeout);
      const parts = result.content ?? [];
      const text = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n");
      const images = parts.filter((p) => p.type === "image");
      if (result.isError) throw new Error(clean(text));
      return { text, images };
    },
    async studios() {
      // Right after connecting the bridge can answer "Unable to reach Roblox Studio"; that only means not yet.
      try { return JSON.parse((await api.call("list_roblox_studios")).text).studios ?? []; }
      catch (error) { api.lastError = error.message; return []; }
    },
    /** A fresh connection sees Studios only after a moment, so poll. */
    async find(match, wait = 4000) {
      const end = Date.now() + wait;
      for (;;) {
        const all = await api.studios();
        const hit = all.find(match);
        if (hit || Date.now() > end) return { hit, all };
        await sleep(200);
      }
    },
    close: () => { child.removeAllListeners("exit"); child.stdin.end(); child.kill(); },
  };
  return api;
}

/** Strips the long internal prefix Studio puts in front of Luau errors. */
export const clean = (text) => String(text).replace(/^sabuiltin_.*CommandExecution:\d+:\s*/s, "");
