// Grey squares for pictures that are not here, so the browser tests run on a
// PC without Dota.
//   node scripts/placeholders.mjs            add the missing ones
//   node scripts/placeholders.mjs --remove   take them out again
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export const placeholder = await sharp({
  create: { width: 64, height: 64, channels: 3, background: "#39424f" },
})
  .png()
  .toBuffer();

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = fileURLToPath(new URL("../reference/", import.meta.url));
  const names = new Set(["midway/baby-roshan.png"]);
  for (const collection of ["midway", "dota"])
    for (const row of JSON.parse(
      readFileSync(root + collection + "/catalog.json", "utf8"),
    )) {
      names.add(row.path);
      if (collection === "midway" && row.kind === "hero")
        names.add("renders/" + row.key + ".png");
    }
  const remove = process.argv.includes("--remove");
  let changed = 0;
  for (const name of names) {
    const file = root + name;
    if (
      remove
        ? !existsSync(file) || !readFileSync(file).equals(placeholder)
        : existsSync(file)
    )
      continue;
    if (remove) rmSync(file);
    else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, placeholder);
    }
    changed++;
  }
  console.log(changed + " placeholders " + (remove ? "removed" : "added"));
}
