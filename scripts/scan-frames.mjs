// Review the same local WinRT OCR results and component matching as the coach.
// node scripts/scan-frames.mjs Hoodwink .work/calibration
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { recognize } from "../src/vision.ts";
import { detectComponents } from "../src/components.ts";
const [hero, dir] = process.argv.slice(2);
const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
if (
  !dir ||
  !entries.some(
    (e) => e.kind === "hero" && e.name === hero && e.collection === "midway",
  )
)
  throw Error("Pass a Midway hero and the local directory of OCR results.");
for (const name of readdirSync(dir)
  .filter((n) => n.endsWith(".json"))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
  const scan = JSON.parse(readFileSync(join(dir, name), "utf8"));
  if (!scan.words || !scan.preview) continue;
  const start = performance.now();
  let result = recognize(scan, entries, hero);
  if (result.round === "shop") {
    const { data, info } = await sharp(
      Buffer.from(scan.preview.split(",")[1], "base64"),
    )
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    result = detectComponents(
      scan,
      result,
      { width: info.width, height: info.height, data },
      entries,
      hero,
    );
  }
  const offers = result.offers.map(
    (o) =>
      o.name +
      (o.price == null ? "" : " " + o.price) +
      (o.confidence < 0.9 ? "?" : ""),
  );
  console.log(
    name,
    result.round,
    result.reliable ? "stable candidate" : "review",
    Math.round(performance.now() - start) + "ms",
    result.lives ?? "-",
    result.owned?.length ?? 0,
    offers.join(", "),
    result.warnings.join(" "),
  );
}
