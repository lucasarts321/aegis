// Compact 6x6 colour descriptors for price-linked component icons.
// Generated from the same local catalog as the library, without another CDN.
import sharp from "sharp";
import { pictures } from "../tests/pictures.mjs";
import { isInventoryOnly } from "../src/strategy.ts";
import { fullRecipes } from "../src/recipes.ts";
import { readFileSync, writeFileSync } from "node:fs";
if (pictures.skip) throw Error("Run npm run art first.");
const rows = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(readFileSync("reference/" + collection + "/catalog.json", "utf8"))
    .filter(
      (e) =>
        e.kind === "item" && e.category !== "Recipe" && !isInventoryOnly(e),
    )
    .map((e) => ({ ...e, collection })),
);
const relevant = new Set(
  rows.filter((e) => e.collection === "midway").map((e) => e.key),
);
for (const key of relevant)
  for (const part of (fullRecipes[key] ?? []).flat()) relevant.add(part);
const icons = {};
for (const r of rows) {
  if (!relevant.delete(r.key)) continue;
  const rgb = await sharp("reference/" + r.path)
    .resize(6, 6, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  if (rgb.length !== 108) throw Error(r.key);
  icons[r.collection + "/item/" + r.key] = rgb.toString("base64");
}
writeFileSync("src/icons.json", JSON.stringify(icons) + "\n");
