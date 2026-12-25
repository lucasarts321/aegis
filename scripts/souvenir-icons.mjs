// Build color references from the bundled art. No player images are needed.
import sharp from "sharp";
import { pictures } from "../tests/pictures.mjs";
import { readFileSync, writeFileSync } from "node:fs";

if (pictures.skip) throw Error("Run npm run art first.");
const descriptors = {};
const catalog = JSON.parse(
  readFileSync("reference/midway/catalog.json", "utf8"),
);
for (const row of catalog) {
  if (row.kind !== "souvenir") continue;
  const bytes = await sharp("reference/" + row.path)
    .resize(10, 10, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer();
  if (bytes.length !== 300 || descriptors[row.key]) throw Error(row.key);
  // Keep identical icons as distinct candidates. They must fail the ambiguity test.
  descriptors[row.key] = bytes.toString("base64");
}
writeFileSync("src/souvenir-icons.json", JSON.stringify(descriptors) + "\n");
