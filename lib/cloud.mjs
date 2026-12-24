// Roblox Open Cloud: the parts Studio has no tool for (publishing, restarting servers, uploading files).
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, extname, basename } from "node:path";
import { sleep } from "./mcp.mjs";

const NAME = "ROBLOX_OPEN_CLOUD_API_KEY";

/** The key comes from the environment, or from the file named by "keyFile" in ~/.giacometti.json. It is never printed. */
function key() {
  if (process.env[NAME]) return process.env[NAME].trim();
  const config = join(homedir(), ".giacometti.json");
  const file = existsSync(config) && JSON.parse(readFileSync(config, "utf8")).keyFile;
  if (!file) throw new Error(`no API key. Set ${NAME}, or put {"keyFile": "path/to/.env"} in ${config}`);
  const text = readFileSync(file, "utf8");
  const found = text.match(new RegExp(`^${NAME}=(.*)$`, "m"))?.[1] ?? (/^\S+$/.test(text.trim()) ? text : "");
  if (!found.trim()) throw new Error(`${file} has no ${NAME}`);
  return found.trim().replace(/^["']|["']$/g, "");
}

async function api(path, options = {}) {
  const response = await fetch("https://apis.roblox.com" + path, { ...options, headers: { "x-api-key": key(), ...options.headers } });
  const text = await response.text();
  if (!response.ok) throw Object.assign(new Error(`Roblox answered ${response.status} for ${path.split("?")[0]}: ${text.slice(0, 300)}`), { status: response.status });
  return text ? JSON.parse(text) : {};
}

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Uploads answer with an operation that finishes later. On a timeout, look at it again; never upload again blindly. */
async function finish(operation) {
  for (let i = 0; i < 60 && !operation.done; i++) {
    await sleep(2000);
    operation = await api("/assets/v1/" + operation.path);
  }
  if (operation.error) throw new Error(operation.error.message);
  if (!operation.done) throw new Error(`still processing after 2 minutes. Do not repeat it; check ${operation.path}`);
  return operation.response;
}

/** Newest first: [{ version, published, at }]. Reads on until it has seen the live one. */
export async function versions(place) {
  const all = [];
  let token = "";
  do {
    const page = await api(`/assets/v1/assets/${place}/versions?maxPageSize=50${token && `&pageToken=${encodeURIComponent(token)}`}`);
    for (const v of page.assetVersions ?? []) all.push({ version: Number(v.path.split("/").pop()), published: !!v.published, at: v.createTime ?? "" });
    token = page.nextPageToken ?? "";
  } while (token && all.length < 1000 && !all.some((v) => v.published));
  if (!all.length) throw new Error(`no versions of place ${place} visible to this key`);
  return all;
}

export const describe = (id) => api(`/assets/v1/assets/${id}`);

/** Where each asset stands with moderation: [{ id, state, name }]. state is Approved, Reviewing, Rejected or Unreadable. */
export async function review(ids) {
  const queue = [...new Set(ids.map(String))], found = new Map();
  async function worker() {
    for (let id; (id = queue.shift()); ) {
      for (let tries = 0; ; tries++) {
        try {
          const asset = await describe(id);
          found.set(id, { id, state: asset.moderationResult?.moderationState ?? "Unreadable", name: asset.displayName ?? "" });
        } catch (error) {
          // A bad key would call every asset unreadable, so that one stops the whole check.
          if (error.status === 401 || !error.status) throw error;
          if (error.status === 429 || error.status >= 500) {
            if (tries >= 5) throw error;
            await sleep(2000 * (tries + 1));
            continue;
          }
          found.set(id, { id, state: "Unreadable", name: `answered ${error.status}` });
        }
        break;
      }
    }
  }
  const order = [...queue];
  await Promise.all(Array.from({ length: 8 }, worker));
  return order.map((id) => found.get(id));
}

/** The file behind an asset, or behind one version of it. */
export async function download(id, version) {
  const { location, errors } = await api(`/asset-delivery-api/v1/assetId/${id}${version ? `/version/${version}` : ""}`);
  if (!location) throw new Error(`no file for ${id}: ${JSON.stringify(errors ?? "").slice(0, 200)}`);
  const response = await fetch(location);
  if (!response.ok) throw new Error(`download of ${id} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

// Roblox refuses a publish while the place has a Team Create server, which lives on for a while after everyone leaves.
const BUSY = /Server is busy and unable to process your upload request/;

/**
 * Makes `bytes` the live version of `place`, then proves the live file is the same. Returns the new version number.
 * Only the busy refusal is sent again, after 2, 4, 8... minutes, up to `attempts` sends in all.
 * `seen` is the newest version the caller checked. Without it, the newest one when publishing starts.
 */
export async function publish(place, bytes, { attempts = 3, wait = sleep, log = () => {}, seen } = {}) {
  seen ??= (await versions(place))[0].version;
  let done;
  for (let attempt = 1; !done; attempt++) {
    const form = new FormData();
    form.append("request", JSON.stringify({ assetId: Number(place), assetType: "Place", published: true }));
    form.append("fileContent", new Blob([bytes], { type: "application/octet-stream" }), "place.rbxl");
    // Other places and waits take long enough for someone to save, and publishing over that would bury their work.
    if ((await versions(place))[0].version !== seen) throw new Error(`place ${place} was saved since it was checked, so it was not sent. Check what changed, then publish.`);
    log(`publishing ${place}, attempt ${attempt} of ${attempts}`);
    try {
      done = await finish(await api(`/assets/v1/assets/${place}`, { method: "PATCH", body: form }));
    } catch (error) {
      if (!BUSY.test(error.message) || attempt >= attempts) throw error;
      const minutes = 2 ** attempt;
      log(`attempt ${attempt} refused: ${error.message}\nwaiting ${minutes} minutes`);
      await wait(minutes * 60000);
    }
  }
  const version = Number(done.revisionId);
  if (hash(await download(place, version)) !== hash(bytes)) throw new Error(`place ${place} version ${version} is live but its file differs from the one sent`);
  return version;
}

/** Closes servers running an older version of exactly these places. An empty list would mean every place, so it is refused. */
export async function restart(places) {
  if (!places.length) throw new Error("name at least one place");
  const universes = new Set();
  for (const place of places) universes.add((await (await fetch(`https://apis.roblox.com/universes/v1/places/${place}/universe`)).json()).universeId);
  const [universe] = universes;
  if (universes.size !== 1 || !universe) throw new Error("those places are not all in one experience");
  await api(`/cloud/v2/universes/${universe}:restartServers`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ placeIds: places.map(Number), closeAllVersions: false, bleedOffServers: false }),
  });
}

const KINDS = {
  ".fbx": ["Model", "model/fbx"], ".glb": ["Model", "model/gltf-binary"], ".gltf": ["Model", "model/gltf+json"],
  ".rbxm": ["Model", "model/x-rbxm"], ".rbxmx": ["Model", "model/x-rbxm"],
  // Image, not Decal: a decal's id does not work in texture properties.
  ".png": ["Image", "image/png"], ".jpg": ["Image", "image/jpeg"], ".jpeg": ["Image", "image/jpeg"], ".bmp": ["Image", "image/bmp"], ".tga": ["Image", "image/tga"],
  ".mp3": ["Audio", "audio/mpeg"], ".ogg": ["Audio", "audio/ogg"], ".wav": ["Audio", "audio/wav"], ".flac": ["Audio", "audio/flac"],
};

/** creator: { groupId } or { userId }. Returns { id, type, moderation }. */
export async function upload(file, name, creator) {
  const [type, mime] = KINDS[extname(file).toLowerCase()] ?? [];
  if (!type) throw new Error(`cannot upload ${extname(file) || "a file with no extension"}. Known: ${Object.keys(KINDS).join(" ")}`);
  const bytes = readFileSync(file);
  if (bytes.length > 20 * 1024 * 1024) throw new Error(`${file} is over Roblox's 20 MB limit`);
  const form = new FormData();
  form.append("request", JSON.stringify({ assetType: type, displayName: name.slice(0, 50), description: name, creationContext: { creator } }));
  form.append("fileContent", new Blob([bytes], { type: mime }), basename(file));
  const done = await finish(await api("/assets/v1/assets", { method: "POST", body: form }));
  return { id: Number(done.assetId), type, moderation: done.moderationResult?.moderationState ?? "unknown" };
}
