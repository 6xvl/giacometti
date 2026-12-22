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
