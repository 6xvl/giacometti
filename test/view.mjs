// node test/view.mjs : reads made-up scan pictures. Needs Python with Pillow, but no Studio and no network.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as view from "../lib/view.mjs";

let failed = 0;
const check = (name, ok, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}`); if (!ok) { failed++; console.log("     " + JSON.stringify(got)); } };
const refuses = (fn) => { try { fn(); return null; } catch (error) { return error.message; } };

check("a view is six numbers, with or without a name", JSON.stringify(view.views("door1 1 2 3 4 5 -6.5\n# note\n0,0,0,1,0,0;1,1,1,2,2,2")) === "[[1,2,3,4,5,-6.5],[0,0,0,1,0,0],[1,1,1,2,2,2]]", view.views("door1 1 2 3 4 5 -6.5\n0,0,0,1,0,0"));
check("a short view is refused", refuses(() => view.views("1,2,3"))?.includes("six numbers"));
check("digits cover every part", view.digits(5) === 1 && view.digits(6) === 2 && view.digits(1295) === 4 && view.digits(1296) === 5);

// Part 7 bright, part 1000 in deep shade, part 40 only two pixels wide.
const dir = mkdtempSync(join(tmpdir(), "giacometti-view-"));
execFileSync("python", ["-I", "-c", `
import sys
from PIL import Image, ImageDraw
C = [(255,0,0),(0,255,0),(0,0,255),(255,255,0),(0,255,255),(255,0,255)]
for k in range(4):
    im = Image.new("RGB", (200, 120)); d = ImageDraw.Draw(im)
    for n, box, shade in ((7, (10,10,60,60), 1), (1000, (60,10,120,60), .3), (40, (150,50,150,51), 1)):
        c = C[n // 6 ** k % 6]; d.rectangle(box, fill=tuple(int(v * shade) for v in c))
    im.save(sys.argv[1] + "/" + str(k) + ".jpg", quality=92, subsampling=0)
`, dir]);
const got = view.decode([0, 1, 2, 3].map((k) => join(dir, `${k}.jpg`)), 4).sort((a, b) => a - b);
check("numbers read back, shaded ones too, and edges add none", JSON.stringify(got) === "[7,1000]", got);
console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;
