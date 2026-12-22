// What can be seen from given camera positions. Every part glows in a colour that spells its number, one base 6 digit a picture.
import { execFileSync } from "node:child_process";

export const COLOURS = 6;
/** Pictures needed per view so that every part has its own number (0 is left for "nothing"). */
export const digits = (parts) => { let n = 1; while (COLOURS ** n < parts + 1) n++; return n; };

/** "x,y,z,lookX,lookY,lookZ", one per line or split by ";". A line may start with a name, # starts a comment. */
export function views(text) {
  const out = [];
  for (const line of text.split(/[\n;]/).map((l) => l.replace(/#.*/, "").trim()).filter(Boolean)) {
    const n = (line.match(/(?<![\w.])-?\d*\.?\d+(?![\w.])/g) ?? []).slice(-6).map(Number);
    if (n.length !== 6) throw new Error(`a view needs six numbers, position then where it looks: ${line}`);
    if (n[0] === n[3] && n[1] === n[4] && n[2] === n[5]) throw new Error(`a view cannot look at its own position: ${line}`);
    out.push(n);
  }
  if (!out.length) throw new Error("no views. Give --from x,y,z,lookX,lookY,lookZ or --views file.txt");
  return out;
}

// Reads the ratio between channels, not their brightness, so shaded and vertex-coloured meshes still read right.
// A pixel counts when its neighbours agree, so an edge between two parts does not invent a third.
const SCRIPT = `
import sys, json
from collections import Counter
from PIL import Image, ImageChops as C
digits, least, files = int(sys.argv[1]), int(sys.argv[2]), json.loads(sys.stdin.read())
CODE = {1: 0, 2: 1, 4: 2, 3: 3, 6: 4, 5: 5}
table = [CODE.get(i, 255) for i in range(256)]
def read(file):
    r, g, b = Image.open(file).convert("RGB").split()
    top = C.lighter(C.lighter(r, g), b)
    half, bits = top.point([v // 2 for v in range(256)]), None
    for ch, bit in ((r, 1), (g, 2), (b, 4)):
        on = C.subtract(ch, half).point([0] + [bit] * 255)
        bits = on if bits is None else C.add(bits, on)
    code = bits.point(table)
    bad = top.point([255 if v < 40 else 0 for v in range(256)])
    for dx, dy in ((1, 0), (0, 1)):
        bad = C.lighter(bad, C.difference(code, C.offset(code, dx, dy)).point([0] + [255] * 255))
    return C.lighter(code, bad).tobytes()
best = Counter()
for i in range(0, len(files), digits):
    for key, n in Counter(zip(*[read(f) for f in files[i:i + digits]])).items():
        if 255 in key: continue
        number = sum(d * 6 ** k for k, d in enumerate(key))
        best[number] = max(best[number], n)
print(json.dumps([k for k, n in best.items() if n >= least and k]))
`;

/** Numbers of the parts in the pictures. files: all digits of the first view, then the next. */
export function decode(files, digitCount, least = 4) {
  let why;
  for (const python of ["python", "python3"]) {
    try {
      return JSON.parse(execFileSync(python, ["-I", "-c", SCRIPT, digitCount, least], { input: JSON.stringify(files), stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1e8 }).toString());
    } catch (error) { why = error.stderr?.toString().trim().split("\n").pop() || why || error.message; }
  }
  throw new Error(`reading the pictures needs Python with Pillow (${why})`);
}
