// node test/cloud.mjs : publish, restart and upload against a pretend Roblox. Touches no network and no real place.
import { writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import * as cloud from "../lib/cloud.mjs";
import { glb, box, colours } from "../lib/glb.mjs";

process.env.ROBLOX_OPEN_CLOUD_API_KEY = "test-key";
let failed = 0;
const check = (name, ok, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}`); if (!ok) { failed++; console.log("     " + JSON.stringify(got)?.slice(0, 300)); } };
const refuses = async (work) => { try { await work(); return null; } catch (e) { return e.message; } };

let calls = [];
let live = Buffer.from("<roblox!place");
globalThis.fetch = async (url, options = {}) => {
  calls.push({ url: String(url), options });
  const reply = (body) => new Response(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  if (url.includes("/versions?")) return reply(url.includes("pageToken") ? { assetVersions: [{ path: "assets/1/versions/7", published: true }] } : { assetVersions: [{ path: "assets/1/versions/9" }, { path: "assets/1/versions/8" }], nextPageToken: "x" });
  if (url.includes("/universe")) return reply({ universeId: url.includes("/places/9/") ? 6 : 5 });
  if (url.includes(":restartServers")) return reply("");
  if (url.includes("asset-delivery-api")) return reply({ location: "https://cdn.test/file" });
  if (url.startsWith("https://cdn.test")) return reply(live);
  const asset = url.match(/\/assets\/v1\/assets\/(\d+)$/)?.[1];
  if (asset && !options.method) {
    if (asset === "404") return new Response("no", { status: 404 });
    if (asset === "401") return new Response("no", { status: 401 });
    if (asset === "429" && calls.filter((c) => c.url.endsWith("/429")).length === 1) return new Response("slow down", { status: 429 });
    return reply({ displayName: "n" + asset, moderationResult: { moderationState: asset === "13" ? "Rejected" : "Approved" } });
  }
  if (options.method === "PATCH") return reply({ done: true, response: { revisionId: "10" } });
  if (options.method === "POST") return reply({ done: true, response: { assetId: "77", moderationResult: { moderationState: "Approved" } } });
  throw new Error("unexpected " + url);
};

const all = await cloud.versions("1");
check("versions reads on to the live one", all[0].version === 9 && all.find((v) => v.published).version === 7, all);
calls = [];
const version = await cloud.publish("1", live);
const sent = JSON.parse(calls.find((c) => c.options.method === "PATCH").options.body.get("request"));
check("publish sends that place as published", version === 10 && sent.published === true && sent.assetId === 1 && sent.assetType === "Place", sent);
check("the key goes to Roblox only", calls.every((c) => c.url.startsWith("https://apis.roblox.com") === !!c.options.headers?.["x-api-key"]), calls.map((c) => c.url));
live = Buffer.from("something else");
check("publish reports a live file that differs", (await refuses(() => cloud.publish("1", Buffer.from("<roblox!place"))))?.includes("differs"));
live = Buffer.from("<roblox!place");
// Roblox's busy refusal, as the operation result. `replies` is used up one publish at a time.
const busy = { done: true, error: { message: "Save failed. Server is busy and unable to process your upload request. Please try again in a couple minutes." } };
const good = { done: true, response: { revisionId: "10" } };
const pretend = globalThis.fetch;
let replies = [], waits = [], lines = [];
globalThis.fetch = async (url, options = {}) => {
  if (options.method !== "PATCH" || !replies.length) return pretend(url, options);
  calls.push({ url: String(url), options });
  const next = replies.shift();
  return next instanceof Response ? next : new Response(JSON.stringify(next));
};
const sends = () => calls.filter((c) => c.options.method === "PATCH").length;
async function attempt(answers, more = {}) {
  calls = []; waits = []; lines = []; replies = [...answers];
  try { return { version: await cloud.publish("1", live, { wait: async (ms) => waits.push(ms / 60000), log: (line) => lines.push(line), ...more }) }; }
  catch (error) { return { error: error.message }; }
}
let got = await attempt([busy, good]);
check("busy then success publishes and checks the live file", got.version === 10 && sends() === 2 && waits.join() === "2" && calls.some((c) => c.url.startsWith("https://cdn.test")), { got, waits });
check("every attempt and wait is told", lines.length === 3 && lines[0].includes("attempt 1 of 3") && lines[1].includes("waiting 2 minutes") && lines[2].includes("attempt 2 of 3"), lines);
got = await attempt([new Response(JSON.stringify({ message: busy.error.message }), { status: 409 }), good]);
check("busy as an HTTP answer is tried again too", got.version === 10 && sends() === 2, got);
got = await attempt([busy, busy, busy, good]);
check("busy every time stops after 3 sends", got.error?.includes("Server is busy") && sends() === 3 && waits.join() === "2,4", { got, waits });
got = await attempt([busy, good], { attempts: 1 });
check("one attempt never waits", got.error?.includes("Server is busy") && sends() === 1 && !waits.length, { got, waits });
got = await attempt([{ done: true, error: { message: "Save failed. Bad file." } }, good]);
check("another operation error fails at once", got.error === "Save failed. Bad file." && sends() === 1 && !waits.length, got);
got = await attempt([new Response("Server error", { status: 500 }), good]);
check("another HTTP error fails at once", got.error?.includes("500") && sends() === 1 && !waits.length, got);
const quiet = globalThis.fetch;
globalThis.fetch = async (url, options) => url.includes("/versions?") ? new Response(JSON.stringify({ assetVersions: [{ path: `assets/1/versions/${sends() ? 10 : 9}`, published: true }] })) : quiet(url, options);
got = await attempt([busy, good]);
check("a save made while waiting stops the retry", got.error?.includes("saved since") && sends() === 1, got);
got = await attempt([good], { seen: 8 });
check("a save made since the check stops the first send", got.error?.includes("saved since") && !sends(), got);
globalThis.fetch = pretend;

// The whole command with two places. Place 1 is refused busy once, and place 2 is saved during that wait.
const home = mkdtempSync(join(tmpdir(), "giacometti-two-"));
writeFileSync(join(home, "roblox.mjs"), `
const busy = ${JSON.stringify(busy)}, good = ${JSON.stringify(good)};
let refused = false, newest = 20;
const real = setTimeout;
globalThis.setTimeout = (done, ms, ...more) => real(done, 0, ...more);
globalThis.fetch = async (url, options = {}) => {
  const reply = (body) => new Response(typeof body === "string" ? body : JSON.stringify(body));
  const place = url.match(/assets\\/(\\d+)/)?.[1];
  if (url.includes("/versions?")) return reply({ assetVersions: [{ path: "assets/" + place + "/versions/" + (place === "2" ? newest : 9), published: true }] });
  if (url.includes("asset-delivery-api")) return reply({ location: "https://cdn.test/file" });
  if (url.startsWith("https://cdn.test")) return reply("<roblox!place");
  if (options.method !== "PATCH") return reply({ displayName: "n" });
  console.log("sent to " + place);
  if (refused) return reply(good);
  refused = true;
  newest = 21;
  return reply(busy);
};
`);
const cli = spawnSync(process.execPath, ["--import", pathToFileURL(join(home, "roblox.mjs")).href, fileURLToPath(new URL("../bin/giacometti.mjs", import.meta.url)), "publish", "1", "--version", "9", "--to", "1,2", "--yes"], { encoding: "utf8", timeout: 30000 });
const told = cli.stdout + cli.stderr;
check("a save on another place during a wait is not published over", cli.status !== 0 && told.includes("published 1 as version 10") && told.includes("place 2 was saved since") && !told.includes("sent to 2"), told);

calls = [];
await cloud.restart(["1", "2"]);
const body = JSON.parse(calls.at(-1).options.body);
check("restart names exactly the given places", JSON.stringify(body.placeIds) === "[1,2]" && body.closeAllVersions === false, body);
calls = [];
check("restart refuses an empty list", (await refuses(() => cloud.restart([])))?.includes("at least one") && !calls.length, calls);
check("restart refuses two experiences", (await refuses(() => cloud.restart(["1", "9"])))?.includes("one experience"));
const dir = mkdtempSync(join(tmpdir(), "giacometti-cloud-"));
writeFileSync(join(dir, "a.png"), "x");
writeFileSync(join(dir, "a.txt"), "x");
calls = [];
const made = await cloud.upload(join(dir, "a.png"), "a", { groupId: "3" });
check("a picture uploads as an Image", made.id === 77 && JSON.parse(calls[0].options.body.get("request")).assetType === "Image", made);
check("an unknown file is refused", (await refuses(() => cloud.upload(join(dir, "a.txt"), "a", {})))?.includes("cannot upload"));

calls = [];
const states = await cloud.review(["11", "13", "404", "429", "11"]);
check("review keeps order, drops repeats, waits when told to slow down", states.map((s) => s.state).join() === "Approved,Rejected,Unreadable,Approved", states);
check("review stops on a bad key", (await refuses(() => cloud.review(["401"])))?.includes("401"));

const part = (name, color) => ({ name, cf: [1, 2, 3, 1, 0, 0, 0, 1, 0, 0, 0, 1], mesh: "b", texture: "", color, transparency: 0.5, cutout: false });
const file = glb([part("A", [0.2, 0.4, 0.6]), part("B", [1, 0, 0]), part("B", [0, 1, 0])], new Map([["b", box([1, 2, 3])]]), new Map());
const read = colours(file);
check("a glb keeps its plain colours", read.length === 1 && read[0].name === "A" && Math.abs(read[0].color[1] - 0.4) < 1e-6 && read[0].transparency === 0.5, read);
console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;
