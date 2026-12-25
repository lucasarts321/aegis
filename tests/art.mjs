import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import assert from "node:assert/strict";
import sharp from "sharp";
const root = resolve(process.argv[2] ?? "reference");
const paths = new Set();
let count = 0;
for (const collection of ["midway", "dota"]) {
  const rows = JSON.parse(
    readFileSync(resolve(root, collection, "catalog.json"), "utf8"),
  );
  const heroes = rows.filter((e) => e.kind === "hero").map((e) => e.name);
  const items = rows.filter((e) => e.kind === "item");
  assert(heroes.length >= (collection === "midway" ? 31 : 128));
  assert(items.length >= (collection === "midway" ? 129 : 566));
  assert.equal(
    new Set(rows.map((e) => e.kind + "/" + e.key)).size,
    rows.length,
  );
  if (collection === "midway") {
    for (const name of heroes) {
      assert(
        items.some((e) => e.pool?.includes(name)),
        name,
      );
      assert(
        rows.some((e) => e.kind === "ability" && e.hero === name),
        name,
      );
      assert(
        rows.some((e) => e.kind === "souvenir" && e.pool?.includes(name)),
        name,
      );
    }
  }
  for (const entry of rows) {
    const file = resolve(root, entry.path);
    assert(file.startsWith(resolve(root, collection) + sep));
    paths.add(file);
    for (const hero of entry.pool ?? []) assert(heroes.includes(hero), hero);
  }
  count += rows.length;
}
const files = [...paths];
for (let i = 0; i < files.length; i += 12)
  await Promise.all(
    files.slice(i, i + 12).map(async (file) => {
      const { info } = await sharp(file, { failOn: "warning" })
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert(info.width >= 16 && info.height >= 16, file);
    }),
  );
console.log(
  "Verified",
  count,
  "rows and decoded",
  paths.size,
  "image files in",
  root,
);
