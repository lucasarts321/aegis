// augment id -> hero ability index (or kind) for the Rust side
import fs from "node:fs";
import { nm, M } from "./lib.mjs";
const C = JSON.parse(
  fs.readFileSync(
    new URL("../../reference/midway/catalog.json", import.meta.url),
  ),
);
const ab = C.filter((e) => e.kind === "ability")
  .map((e) => e.key.replace(/_dc$/, ""))
  .sort((a, b) => b.length - a.length);
const A = ["?", "relic", "stat_bonus", "active_bonus", "support_all", "other"];
const rows = [];
const rel = C.filter((e) => e.kind === "souvenir")
  .map((e) => e.key.replace("dark_carnival_", ""))
  .sort((a, b) => b.length - a.length);
const { nameToId } = await import("./lib.mjs");
for (const l of fs.readFileSync("data/scrolls.txt", "utf8").split("\n")) {
  const [id, n] = l.split(" ");
  let k,
    ra = 0;
  if (n.startsWith("relic_")) {
    k = "relic";
    const q = rel.find((x) => n.startsWith(x));
    ra = q ? (nameToId["item_dark_carnival_" + q] ?? 0) : 0;
  } else if (["stat_bonus", "active_bonus", "support_all"].includes(n)) k = n;
  else k = ab.find((a) => n.startsWith(a)) ?? "other";
  let i = A.indexOf(k);
  if (i < 0) {
    A.push(k);
    i = A.length - 1;
  }
  rows.push([id, n, i, ra].join(" "));
}
fs.writeFileSync("data/augs.txt", rows.join("\n"));
fs.writeFileSync("data/abilities.txt", A.join("\n"));
console.log(
  rows.length,
  A.length,
  rows
    .filter((r) => / 5 0$/.test(r))
    .slice(0, 20)
    .join(" | "),
  rows
    .filter((r) => / 1 /.test(r))
    .slice(0, 4)
    .join(" | "),
);
