// Writes one .glb from meshes read out of Studio: geometry, textures, bones and weights. 1 stud = 1 unit.

/** Turns the packed buffer from luau.meshOpen into glTF-style arrays, scaled to the part's size. */
export function unpack(head, bytes) {
  let at = 0;
  const floats = (n) => { const a = new Float32Array(bytes.buffer.slice(bytes.byteOffset + at, bytes.byteOffset + at + n * 4)); at += n * 4; return a; };
  const ints = (n) => { const a = new Uint32Array(bytes.buffer.slice(bytes.byteOffset + at, bytes.byteOffset + at + n * 4)); at += n * 4; return a; };
  const p = floats(head.v * 3), n = floats(head.n * 3), u = floats(head.u * 2), corners = ints(head.f * 9);
  const joint = head.bones.length ? ints(head.v * 4) : null, weight = joint && floats(head.v * 4);
  const lo = [0, 1, 2].map((k) => { let m = Infinity; for (let i = k; i < p.length; i += 3) m = Math.min(m, p[i]); return m; });
  const hi = [0, 1, 2].map((k) => { let m = -Infinity; for (let i = k; i < p.length; i += 3) m = Math.max(m, p[i]); return m; });
  const mid = lo.map((v, k) => (v + hi[k]) / 2);
  const scale = lo.map((v, k) => (hi[k] - v > 1e-6 ? head.size[k] / (hi[k] - v) : 1));
  const out = { position: [], normal: [], uv: [], joints: joint && [], weights: joint && [], index: [], triangles: head.f };
  const seen = new Map(); // glTF wants one index per corner, Studio keeps position, normal and UV apart
  for (let c = 0; c < corners.length; c += 3) {
    const [v, m, t] = [corners[c], corners[c + 1], corners[c + 2]];
    const id = `${v},${m},${t}`;
    let i = seen.get(id);
    if (i === undefined) {
      seen.set(id, (i = seen.size));
      for (let k = 0; k < 3; k++) out.position.push((p[v * 3 + k] - mid[k]) * scale[k]);
      const w = [0, 1, 2].map((k) => n[m * 3 + k] / scale[k]);
      const l = Math.hypot(...w) || 1;
      out.normal.push(...w.map((x) => x / l));
      out.uv.push(u[t * 2], u[t * 2 + 1]);
      if (joint) {
        const s = [0, 1, 2, 3].map((k) => weight[v * 4 + k]), sum = s.reduce((a, b) => a + b, 0);
        for (let k = 0; k < 4; k++) { out.joints.push(s[k] > 0 ? joint[v * 4 + k] : 0); out.weights.push(sum ? s[k] / sum : k ? 0 : 1); }
      }
    }
    out.index.push(i);
  }
  out.bones = head.bones.map((b) => ({ name: b.name, parent: b.parent, matrix: matrix(b.cf.map((x, k) => (k < 3 ? (x - mid[k]) * scale[k] : x))) }));
  return out;
}

export function box([x, y, z]) {
  const out = { position: [], normal: [], uv: [], index: [], bones: [], triangles: 12 };
  for (let axis = 0; axis < 3; axis++) for (const side of [1, -1]) {
    const a = (axis + 1) % 3, b = (axis + 2) % 3, first = out.position.length / 3;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const c = [0, 0, 0]; c[axis] = side; c[a] = s * side; c[b] = t;
      out.position.push(c[0] * x / 2, c[1] * y / 2, c[2] * z / 2);
      out.normal.push(...[0, 1, 2].map((k) => (k === axis ? side : 0)));
      out.uv.push((s + 1) / 2, (1 - t) / 2);
    }
    out.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return out;
}

// CFrame components are x y z then rows; glTF matrices are columns.
const matrix = ([x, y, z, a, b, c, d, e, f, g, h, i]) => [a, d, g, 0, b, e, h, 0, c, f, i, 0, x, y, z, 1];
function inverse(m) { // rotation and position only
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0];
  return [...r, ...[0, 1, 2].map((k) => -(m[k * 4] * m[12] + m[k * 4 + 1] * m[13] + m[k * 4 + 2] * m[14])), 1];
}
const times = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0));

/** Plain colours and transparency in a .glb by object name. A name used with two different looks is left out. */
export function colours(bytes) {
  if (bytes.toString("latin1", 0, 4) !== "glTF") return [];
  const g = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const found = new Map();
  for (const node of g.nodes ?? []) {
    const material = g.materials?.[g.meshes?.[node.mesh]?.primitives[0].material];
    if (!material || !node.name) continue;
    const { baseColorTexture, baseColorFactor = [1, 1, 1, 1] } = material.pbrMetallicRoughness ?? {};
    const look = { name: node.name, color: baseColorTexture ? null : baseColorFactor.slice(0, 3).map(srgb), transparency: 1 - baseColorFactor[3] };
    found.set(node.name, found.has(node.name) && JSON.stringify(found.get(node.name)) !== JSON.stringify(look) ? null : look);
  }
  return [...found.values()].filter((v) => v && (v.color || v.transparency > 0));
}
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** parts: [{ name, cf, mesh (key), texture (id or ""), color, transparency, cutout }], meshes: Map key -> arrays, images: Map id -> bytes */
export function glb(parts, meshes, images) {
  const g = { asset: { version: "2.0", generator: "giacometti" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const blobs = [];
  let length = 0;
  const view = (bytes, target) => {
    const pad = (4 - (bytes.length % 4)) % 4;
    g.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...(target && { target }) });
    blobs.push(bytes, Buffer.alloc(pad));
    length += bytes.length + pad;
    return g.bufferViews.length - 1;
  };
  const accessor = (array, type, size, target) => {
    const component = array instanceof Float32Array ? 5126 : array instanceof Uint16Array ? 5123 : 5125;
    const item = { bufferView: view(Buffer.from(array.buffer), target), componentType: component, count: array.length / size, type };
    if (type === "VEC3" && target) {
      item.min = [Infinity, Infinity, Infinity]; item.max = [-Infinity, -Infinity, -Infinity];
      array.forEach((v, i) => { item.min[i % 3] = Math.min(item.min[i % 3], v); item.max[i % 3] = Math.max(item.max[i % 3], v); });
    }
    g.accessors.push(item);
    return g.accessors.length - 1;
  };
  const F = (a) => new Float32Array(a);
  const geometry = new Map(), textures = new Map(), materials = new Map(), pairs = new Map();
  for (const part of parts) {
    const mesh = meshes.get(part.mesh);
    if (!geometry.has(part.mesh)) {
      const attributes = { POSITION: accessor(F(mesh.position), "VEC3", 3, 34962), NORMAL: accessor(F(mesh.normal), "VEC3", 3, 34962), TEXCOORD_0: accessor(F(mesh.uv), "VEC2", 2, 34962) };
      if (mesh.bones.length) {
        attributes.JOINTS_0 = accessor(new Uint16Array(mesh.joints), "VEC4", 4, 34962);
        attributes.WEIGHTS_0 = accessor(F(mesh.weights), "VEC4", 4, 34962);
      }
      geometry.set(part.mesh, { attributes, indices: accessor(new Uint32Array(mesh.index), "SCALAR", 1, 34963), bind: mesh.bones.length ? accessor(F(mesh.bones.flatMap((b) => inverse(b.matrix))), "MAT4", 16) : null });
    }
    const image = images.get(part.texture);
    const look = JSON.stringify([image ? part.texture : part.color, part.transparency, part.cutout]);
    if (!materials.has(look)) {
      const pbr = { metallicFactor: 0, roughnessFactor: 1, baseColorFactor: [...(image ? [1, 1, 1] : part.color.map(linear)), 1 - part.transparency] };
      if (image) {
        if (!textures.has(part.texture)) {
          (g.images ??= []).push({ bufferView: view(image), mimeType: image[0] === 0x89 ? "image/png" : "image/jpeg", name: String(part.texture) });
          (g.textures ??= []).push({ source: g.images.length - 1 });
          textures.set(part.texture, g.textures.length - 1);
        }
        pbr.baseColorTexture = { index: textures.get(part.texture) };
      }
      g.materials.push({ name: image ? `Texture ${part.texture}` : `Colour ${g.materials.length + 1}`, pbrMetallicRoughness: pbr, ...(part.transparency > 0 ? { alphaMode: "BLEND" } : part.cutout ? { alphaMode: "MASK" } : {}) });
      materials.set(look, g.materials.length - 1);
    }
    const pair = part.mesh + look;
    if (!pairs.has(pair)) {
      const { attributes, indices } = geometry.get(part.mesh);
      g.meshes.push({ name: part.name, primitives: [{ attributes, indices, material: materials.get(look) }] });
      pairs.set(pair, g.meshes.length - 1);
    }
    const node = { name: part.name, mesh: pairs.get(pair), matrix: matrix(part.cf) };
    g.scenes[0].nodes.push(g.nodes.push(node) - 1);
    if (mesh.bones.length) {
      const first = g.nodes.length, children = mesh.bones.map(() => []);
      mesh.bones.forEach((b, i) => {
        if (b.parent >= 0) children[b.parent].push(first + i);
        g.nodes.push({ name: b.name, matrix: b.parent >= 0 ? times(inverse(mesh.bones[b.parent].matrix), b.matrix) : b.matrix });
      });
      children.forEach((list, i) => { if (list.length) g.nodes[first + i].children = list; });
      node.children = mesh.bones.flatMap((b, i) => (b.parent < 0 ? [first + i] : []));
      node.skin = (g.skins ??= []).push({ joints: mesh.bones.map((_, i) => first + i), inverseBindMatrices: geometry.get(part.mesh).bind }) - 1;
    }
  }
  g.buffers.push({ byteLength: length });
  let json = Buffer.from(JSON.stringify(g));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const word = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
  return Buffer.concat([word(0x46546c67, 2, 28 + json.length + length, json.length, 0x4e4f534a), json, word(length, 0x004e4942), ...blobs]);
}
