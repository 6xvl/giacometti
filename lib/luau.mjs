// Luau run inside Studio. Every snippet returns one compact string.

/** A Luau string literal for any text (long brackets, level chosen so nothing inside closes it). */
export function lit(text) {
  let eq = "";
  while ((text + "]").includes("]" + eq + "]")) eq += "=";
  // Luau drops a newline right after the opening bracket, so add one to keep the text's own.
  return `[${eq}[\n${text}]${eq}]`;
}

export const b64 = (text) => Buffer.from(text, "utf8").toString("base64");

/** Shared helpers: path lookup ("A.B.C", or "A/B/C" when a name has a dot), decode, value printing. */
const PRELUDE = `
local Editor = game:GetService("ScriptEditorService")
local Encoding = game:GetService("EncodingService")
local function split(path)
  local parts = {}
  local sep = path:find("/", 1, true) and "/" or "%."
  for piece in (path .. (sep == "/" and "/" or ".")):gmatch("(.-)" .. sep) do table.insert(parts, piece) end
  if parts[1] == "game" then table.remove(parts, 1) end
  return parts
end
local function find(path)
  local at = game
  for i, name in (type(path) == "table" and path or split(path)) do
    local next = at:FindFirstChild(name)
    if not next and i == 1 then local ok, service = pcall(game.GetService, game, name) if ok then next = service end end
    if not next then error("no '" .. name .. "' in " .. (at == game and "game" or at:GetFullName()), 0) end
    at = next
  end
  return at
end
local function decode(s) return buffer.tostring(Encoding:Base64Decode(buffer.fromstring(s))) end
local function encode(s) return buffer.tostring(Encoding:Base64Encode(buffer.fromstring(s))) end
local function num(n) return (("%.3f"):format(n):gsub("%.?0+$", "")) end
local function show(v)
  local t = typeof(v)
  if t == "number" then return num(v) end
  if t == "Vector3" then return num(v.X) .. "," .. num(v.Y) .. "," .. num(v.Z) end
  if t == "Color3" then return "#" .. v:ToHex() end
  if t == "CFrame" then return show(v.Position) end
  if t == "Instance" then return v:GetFullName() end
  if t == "EnumItem" then return v.Name end
  return tostring(v)
end
local ROOTS = { "Workspace", "ReplicatedStorage", "ReplicatedFirst", "ServerScriptService", "ServerStorage",
  "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService", "Teams", "TextChatService" }
`;

const wrap = (body) => PRELUDE + body;

export const tree = (path, depth, limit) => wrap(`
local out, limit = {}, ${limit}
local function walk(node, indent, left)
  local groups, order = {}, {}
  for _, child in node:GetChildren() do
    local leaf = #child:GetChildren() == 0
    local key = child.ClassName .. "\\0" .. child.Name .. (leaf and "" or "\\0" .. tostring(#order))
    if not groups[key] then groups[key] = { child, 0 } table.insert(order, key) end
    groups[key][2] += 1
  end
  for _, key in order do
    if #out >= limit then return end
    local child, count = groups[key][1], groups[key][2]
    local kids = #child:GetChildren()
    table.insert(out, indent .. child.Name .. " " .. child.ClassName .. (count > 1 and " x" .. count or "")
      .. (kids > 0 and left <= 1 and " (" .. kids .. ")" or ""))
    if kids > 0 and left > 1 then walk(child, indent .. " ", left - 1) end
  end
end
local path = ${lit(path)}
if path == "" then
  for _, name in ROOTS do
    local service = game:GetService(name)
    if #service:GetChildren() > 0 then
      table.insert(out, name .. " (" .. #service:GetChildren() .. ")")
      if ${depth} > 1 then walk(service, " ", ${depth} - 1) end
    end
  end
else walk(find(path), "", ${depth}) end
if #out >= limit then table.insert(out, "... stopped at " .. limit .. " lines; narrow the path or lower -d") end
return table.concat(out, "\\n")`);

export const info = (path, names) => wrap(`
local it = find(${lit(path)})
local out = { it:GetFullName() .. " " .. it.ClassName }
local names = string.split(${lit(names.join(","))}, ",")
if names[1] == "" then
  names = { "Position", "Orientation", "Size", "Color", "Material", "Transparency", "Anchored", "CanCollide", "MeshId",
    "TextureID", "Image", "Text", "TextSize", "AnchorPoint", "Visible", "Enabled", "BackgroundTransparency", "SoundId",
    "Volume", "Value", "PrimaryPart", "Part0", "Part1", "ActionText", "HoldDuration", "Disabled", "RunContext" }
end
for _, name in names do
  local ok, value = pcall(function() return (it :: any)[name] end)
  if ok and value ~= nil and value ~= "" then table.insert(out, name .. "=" .. show(value)) end
end
for name, value in it:GetAttributes() do table.insert(out, "@" .. name .. "=" .. show(value)) end
if #it:GetTags() > 0 then table.insert(out, "tags=" .. table.concat(it:GetTags(), ",")) end
if #it:GetChildren() > 0 then table.insert(out, "children=" .. #it:GetChildren()) end
return table.concat(out, "\\n")`);

export const locate = (name, cls, limit) => wrap(`
local want, class = string.lower(${lit(name)}), ${lit(cls)}
local out, total = {}, 0
for _, root in ROOTS do
  for _, it in game:GetService(root):GetDescendants() do
    if (want == "" or string.find(string.lower(it.Name), want, 1, true)) and (class == "" or it:IsA(class)) then
      total += 1
      if #out < ${limit} then table.insert(out, it:GetFullName() .. " " .. it.ClassName) end
    end
  end
end
if total > #out then table.insert(out, "... " .. total - #out .. " more") end
return #out > 0 and table.concat(out, "\\n") or "no matches"`);

export const grep = (needle, isPattern, path, limit) => wrap(`
local needle, path = ${lit(needle)}, ${lit(path)}
local roots = {}
if path == "" then for _, name in ROOTS do table.insert(roots, game:GetService(name)) end else table.insert(roots, find(path)) end
local out, total = {}, 0
local function scan(it)
  if not it:IsA("LuaSourceContainer") then return end
  local ok, source = pcall(Editor.GetEditorSource, Editor, it)
  if not ok then return end
  local n, header = 0, false
  for line in (source .. "\\n"):gmatch("(.-)\\n") do
    n += 1
    if string.find(line, needle, 1, ${isPattern ? "false" : "true"}) then
      total += 1
      if total <= ${limit} then
        if not header then table.insert(out, it:GetFullName()) header = true end
        table.insert(out, " " .. n .. ": " .. string.sub((line:gsub("^%s+", "")), 1, 160))
      end
    end
  end
end
for _, root in roots do scan(root) for _, it in root:GetDescendants() do scan(it) end end
if total > ${limit} then table.insert(out, "... " .. total - ${limit} .. " more matches") end
return #out > 0 and table.concat(out, "\\n") or "no matches"`);

export const lines = (path, from, to) => wrap(`
local it = find(${lit(path)})
local all = string.split(Editor:GetEditorSource(it), "\\n")
local out = { it:GetFullName() .. " (" .. #all .. " lines)" }
for n = ${from}, math.min(${to}, #all) do table.insert(out, n .. " " .. (all[n]:gsub("\\r$", ""))) end
return table.concat(out, "\\n")`);

/** One piece of a script's source, base64, so nothing is lost to output limits. */
export const chunk = (path, from, size) => wrap(`
local source = Editor:GetEditorSource(find(${lit(path)}))
return #source .. ":" .. encode(string.sub(source, ${from} + 1, ${from + size}))`);

/** Writes only if the script still holds `old` (null creates a new script of `cls`). */
export const put = (path, old, next, cls) => wrap(`
local path, new = ${lit(path)}, decode(${lit(b64(next))})
local ok, problem = loadstring(new)
if not ok then return "SYNTAX " .. tostring(problem) end
${old === null ? `
local parts = split(path)
local name = table.remove(parts)
local parent = find(parts)
if parent:FindFirstChild(name) then return "EXISTS already; pull it first" end
local it = Instance.new(${lit(cls)})
it.Name = name
it.Parent = parent
Editor:UpdateSourceAsync(it, function() return new end)
` : `
local it = find(path)
local old, stale = decode(${lit(b64(old))}), false
Editor:UpdateSourceAsync(it, function(current)
  if current ~= old then stale = true return nil end
  return new
end)
if stale then return "STALE: changed in Studio since your pull. Pull again and redo the edit." end
`}
return Editor:GetEditorSource(it) == new and "OK " .. it:GetFullName() .. " " .. #new .. " bytes" or "NOT WRITTEN"`);

/** Centre and radius of anything with a place in the world. */
export const bounds = (path) => wrap(`
local it = find(${lit(path)})
local cf, size
if it:IsA("Model") then cf, size = it:GetBoundingBox()
elseif it:IsA("BasePart") then cf, size = it.CFrame, it.Size
else
  local model = Instance.new("Model")
  for _, d in it:GetDescendants() do if d:IsA("BasePart") then local c = d:Clone() c.Parent = model end end
  if #model:GetChildren() == 0 then error(it:GetFullName() .. " has nothing to look at", 0) end
  cf, size = model:GetBoundingBox()
  model:Destroy()
end
local c, look, right = cf.Position, cf.LookVector, cf.RightVector
return table.concat({ c.X, c.Y, c.Z, size.Magnitude / 2, look.X, look.Y, look.Z, right.X, right.Y, right.Z }, " ")`);

/** Lists what can be exported under a path and keeps those parts in `shared` for meshOpen. */
export const meshList = (path, limit) => wrap(`
local it = find(${lit(path)})
local parts, skipped = {}, {}
local function add(d)
  if d:IsA("MeshPart") or (d:IsA("Part") and d.Shape == Enum.PartType.Block and not d:FindFirstChildWhichIsA("DataModelMesh")) then table.insert(parts, d)
  elseif d:IsA("BasePart") and d.Transparency < 1 then table.insert(skipped, d.Name .. " " .. d.ClassName) end
end
add(it) for _, d in it:GetDescendants() do add(d) end
for i = #parts, 1, -1 do if parts[i].Transparency >= 1 then table.remove(parts, i) end end
if #parts == 0 then error(it:GetFullName() .. " has no visible mesh or block to export", 0) end
if #parts > ${limit} then error(#parts .. " parts is over the limit of ${limit}; export something smaller", 0) end
local origin
if it:IsA("BasePart") then origin = it.CFrame -- its own axes; a pivot can be turned
elseif it:IsA("Model") then origin = it:GetPivot()
else local sum = Vector3.zero for _, d in parts do sum += d.Position end origin = CFrame.new(sum / #parts) end
shared.giacometti = { parts = parts }
local out = {}
for i, d in parts do
  local mesh, texture, cutout = d:IsA("MeshPart"), "", false
  if mesh then
    local look = d:FindFirstChildOfClass("SurfaceAppearance")
    texture = d.TextureID
    if look then texture = look.ColorMap cutout = look.AlphaMode == Enum.AlphaMode.Transparency end
  end
  table.insert(out, { name = d.Name, mesh = (mesh and d.MeshId or "box") .. "|" .. tostring(d.Size), box = not mesh, size = { d.Size.X, d.Size.Y, d.Size.Z },
    texture = string.match(texture, "%d+$") or "", color = { d.Color.R, d.Color.G, d.Color.B }, transparency = d.Transparency, cutout = cutout,
    cf = { origin:ToObjectSpace(d.CFrame):GetComponents() } })
end
return game:GetService("HttpService"):JSONEncode({ parts = out, skipped = skipped })`);

/** Packs the geometry of listed part n into one buffer kept in \`shared\`; returns its layout as JSON. */
export const meshOpen = (n) => wrap(`
local part = shared.giacometti.parts[${n}]
local em = game:GetService("AssetService"):CreateEditableMeshAsync(part.MeshContent, { FixedSize = true })
local function index(ids) local map = {} for i, id in ids do map[id] = i - 1 end return map end
local V, N, U, F, B = em:GetVertices(), em:GetNormals(), em:GetUVs(), em:GetFaces(), em:GetBones()
local v, n, u, b = index(V), index(N), index(U), index(B)
local out = buffer.create(#V * 12 + #N * 12 + #U * 8 + #F * 36 + (#B > 0 and #V * 32 or 0))
local at = 0
local function f32(x) buffer.writef32(out, at, x) at += 4 end
local function u32(x) buffer.writeu32(out, at, x) at += 4 end
for _, id in V do local p = em:GetPosition(id) f32(p.X) f32(p.Y) f32(p.Z) end
for _, id in N do local p = em:GetNormal(id) f32(p.X) f32(p.Y) f32(p.Z) end
for _, id in U do local p = em:GetUV(id) f32(p.X) f32(p.Y) end
for _, id in F do
  local a, c, d = em:GetFaceVertices(id), em:GetFaceNormals(id), em:GetFaceUVs(id)
  for k = 1, 3 do u32(v[a[k]]) u32(n[c[k]]) u32(u[d[k]]) end
end
local bones = {}
if #B > 0 then
  -- all joints first, then all weights: the reader takes them as two arrays
  for _, id in V do local list = em:GetVertexBones(id) for k = 1, 4 do u32(list[k] and b[list[k]] or 0) end end
  for _, id in V do local list = em:GetVertexBoneWeights(id) for k = 1, 4 do f32(list[k] or 0) end end
  for _, id in B do table.insert(bones, { name = em:GetBoneName(id), parent = b[em:GetBoneParent(id)] or -1, cf = { em:GetBoneCFrame(id):GetComponents() } }) end
end
em:Destroy()
shared.giacometti.data = buffer.tostring(out)
return game:GetService("HttpService"):JSONEncode({ v = #V, n = #N, u = #U, f = #F, bones = bones, bytes = buffer.len(out), size = { part.Size.X, part.Size.Y, part.Size.Z } })`);

export const meshChunk = (from, size) => wrap(`return encode(string.sub(shared.giacometti.data, ${from} + 1, ${from + size}))`);
export const meshDone = () => `shared.giacometti = nil return "ok"`;

/** Every sound and picture the place uses, by property or by id in a script: "id where" lines. */
export const assets = () => wrap(`
local PROPS = { Sound = {"SoundId"}, Decal = {"Texture"}, ImageLabel = {"Image"}, ImageButton = {"Image"}, MeshPart = {"TextureID"},
  SurfaceAppearance = {"ColorMap", "NormalMap", "RoughnessMap", "MetalnessMap"}, ParticleEmitter = {"Texture"}, Beam = {"Texture"}, Trail = {"Texture"} }
PROPS.Texture = PROPS.Decal
local seen, out = {}, {}
local function add(id, it)
  if not id or #id < 6 or seen[id] then return end
  seen[id] = true
  table.insert(out, id .. " " .. it:GetFullName():gsub("[\\r\\n]", " "))
end
for _, name in ROOTS do
  for _, it in game:GetService(name):GetDescendants() do
    for _, prop in PROPS[it.ClassName] or {} do
      local ok, value = pcall(function() return it[prop] end)
      if ok then add(tostring(value):match("%d+$"), it) end
    end
    if it:IsA("LuaSourceContainer") then
      local ok, source = pcall(Editor.GetEditorSource, Editor, it)
      if ok then for id in source:gmatch("rbxassetid://(%d+)") do add(id, it) end end
    end
  end
end
return table.concat(out, "\\n")`);

const partsUnder = (paths) => `
local list = {}
for _, path in { ${paths.map(lit).join(", ")} } do
  local root = find(path)
  local all = root:GetDescendants()
  table.insert(all, root)
  for _, it in all do if it:IsA("BasePart") and not it:IsA("Terrain") and it.Transparency < 1 then table.insert(list, it) end end
end
`;
const KEY = `local function key(it) local p = it.Position return ("%s;%.2f;%.2f;%.2f"):format(it.Name:gsub("[;%c]", " "), p.X, p.Y, p.Z) end`;

/** Turns an open local copy black, so that only the numbered parts glow. Not undone: the copy is for scanning only. */
export const scanStart = (paths, open) => wrap(`
if game.PlaceId ~= 0 then error("this is a real place and a scan repaints everything in it. Use: giacometti download <placeId>, then start that file", 0) end
if workspace:GetAttribute("GiacomettiScanned") then error("this copy was already repainted by a scan. Start a fresh download", 0) end
${partsUnder(paths)}
if #list == 0 then error("no visible parts there", 0) end
for _, path in { ${open.map(lit).join(", ")} } do
  local root = find(path)
  local all = root:GetDescendants()
  table.insert(all, root)
  for _, it in all do if it:IsA("BasePart") then it.Transparency = 1 end end
end
workspace:SetAttribute("GiacomettiScanned", true)
local lighting = game:GetService("Lighting")
lighting:ClearAllChildren()
for name, value in { Brightness = 0, Ambient = Color3.new(), OutdoorAmbient = Color3.new(), ClockTime = 0, FogStart = 1e6, FogEnd = 1e6,
  GlobalShadows = false, EnvironmentDiffuseScale = 0, EnvironmentSpecularScale = 0, ExposureCompensation = 0 } do lighting[name] = value end
local sky = Instance.new("Sky")
sky.CelestialBodiesShown = false
sky.StarCount = 0
for _, face in { "Bk", "Dn", "Ft", "Lf", "Rt", "Up" } do sky["Skybox" .. face] = "" end
sky.Parent = lighting
local target = {}
for _, it in list do target[it] = true end
for _, it in workspace:GetDescendants() do
  if it:IsA("Light") or it:IsA("LayerCollector") or it:IsA("ParticleEmitter") or it:IsA("Beam") or it:IsA("Trail") or it:IsA("Decal")
    or it:IsA("SurfaceAppearance") or it:IsA("Highlight") or it:IsA("Fire") or it:IsA("Smoke") or it:IsA("Sparkles") then it:Destroy()
  elseif it:IsA("BasePart") and not it:IsA("Terrain") then
    if it:IsA("MeshPart") then it.TextureID = "" end
    if it.Transparency > 0.05 and not target[it] then it.Transparency = 1 elseif target[it] then it.Transparency = 0 end
    it.Material = target[it] and Enum.Material.Neon or Enum.Material.SmoothPlastic
    it.Color = Color3.new()
    it.Reflectance = 0
  end
end
shared.giacomettiScan = { list = list, size = {} }
for i, it in list do shared.giacomettiScan.size[i] = it.Size end
return tostring(#list)`);

/** Colours every part by one digit of its number. scale under 1 opens gaps between leaves that are really see-through. */
export const scanPaint = (digit, scale) => `
local scan = assert(shared.giacomettiScan, "no scan running")
local colours = { [0] = Color3.new(1, 0, 0), Color3.new(0, 1, 0), Color3.new(0, 0, 1), Color3.new(1, 1, 0), Color3.new(0, 1, 1), Color3.new(1, 0, 1) }
for i, it in scan.list do
  it.Color = colours[i // 6 ^ ${digit} % 6]
  local size = scan.size[i] * ${scale}
  if it.Size ~= size then it.Size = size end
end
workspace.CurrentCamera.FieldOfView = 100
return "ok"`;

/** What was not seen, as "name;x;y;z" lines. */
export const scanUnseen = (seen) => wrap(`
${KEY}
local seen, out = {}, {}
for _, i in { ${seen.join(",")} } do seen[i] = true end
for i, it in shared.giacomettiScan.list do if not seen[i] then table.insert(out, key(it)) end end
return "UNSEEN\\n" .. table.concat(out, "\\n")`);

/** Tags the listed parts, and takes the tag off every other part under those paths. */
export const mark = (paths, lines, tag) => wrap(`
${KEY}
local Tags = game:GetService("CollectionService")
local tag, want, total = ${lit(tag)}, {}, 0
for line in (${lit(lines.join("\n"))}):gmatch("[^\\n]+") do if not want[line] then want[line] = 0 total += 1 end end
${partsUnder(paths)}
local on, off, missing = 0, 0, 0
for _, it in list do
  local k = key(it)
  if want[k] then want[k] += 1 it:AddTag(tag) on += 1 elseif it:HasTag(tag) then it:RemoveTag(tag) off += 1 end
end
for _, n in want do if n == 0 then missing += 1 end end
return ("OK tagged %d of %d parts, tag removed from %d, %d listed parts not found (moved or deleted since the scan)"):format(on, #list, off, missing)`);

export const owner = () => `return game.CreatorType.Name .. " " .. game.CreatorId`;

const LOAD = (id) => `
local ok, got = pcall(function() return game:GetObjects("rbxassetid://${id}") end)
if not ok then
  if not string.find(tostring(got), "Invalid XML") then error(got, 0) end
  got = { game:GetService("AssetService"):CreateMeshPartAsync(Content.fromUri("rbxassetid://${id}")) } -- a bare mesh, not a model
end
if #got == 0 then error("asset ${id} is empty", 0) end`;

/** Puts an uploaded model under a parent. colours: [{ name, color, transparency }], because Roblox drops plain colours from uploads. */
export const insert = (id, parent, name, colours = []) => wrap(`
local parent = find(${lit(parent)})${LOAD(id)}
local it = got[1]
if #got > 1 then it = Instance.new("Model") for _, x in got do x.Parent = it end end
local parts, inside = {}, it:GetDescendants()
table.insert(inside, it)
for _, d in inside do
  if d:IsA("LuaSourceContainer") then it:Destroy() error("asset ${id} contains scripts; not inserted", 0) end
  if d:IsA("BasePart") then d.Anchored = true table.insert(parts, d) end
end
local function plain(s) return (string.lower(s):gsub("%W", "")) end
for _, c in game:GetService("HttpService"):JSONDecode(${lit(JSON.stringify(colours))}) do
  for _, d in parts do
    if plain(d.Name) == plain(c.name) then
      if c.color then d.Color = Color3.new(c.color[1], c.color[2], c.color[3]) end
      d.Transparency = c.transparency
    end
  end
end
it.Name = ${lit(name)}
it.Parent = parent
game:GetService("ChangeHistoryService"):SetWaypoint("giacometti import")
local size = it:IsA("Model") and it:GetExtentsSize() or it:IsA("BasePart") and it.Size
local out = { "OK " .. it:GetFullName() .. " " .. it.ClassName .. (size and " size " .. show(size) or "") }
for i, d in parts do if i <= 20 then table.insert(out, " " .. d.Name .. " " .. d.ClassName .. " size " .. show(d.Size) .. (d:IsA("MeshPart") and " " .. d.MeshId or "")) end end
return table.concat(out, "\\n")`);

/** Gives an existing MeshPart the new geometry and keeps its size, place, texture, bones and other children. */
export const onto = (id, path) => wrap(`
local it = find(${lit(path)})
if not it:IsA("MeshPart") then error(it:GetFullName() .. " is not a MeshPart", 0) end${LOAD(id)}
local new = {}
for _, x in got do if x:IsA("MeshPart") then table.insert(new, x) end for _, d in x:GetDescendants() do if d:IsA("MeshPart") then table.insert(new, d) end end end
if #new ~= 1 then error("asset ${id} has " .. #new .. " meshes; --onto needs exactly one", 0) end
local was, size, texture, pivot = it.MeshId, it.Size, it.TextureID, it.PivotOffset
it:ApplyMesh(new[1])
it.Size, it.TextureID, it.PivotOffset = size, texture ~= "" and texture or new[1].TextureID, pivot
for _, x in got do x:Destroy() end
game:GetService("ChangeHistoryService"):SetWaypoint("giacometti import")
return "OK " .. it:GetFullName() .. " " .. was .. " -> " .. it.MeshId`);
