// AI fit scores -> small integers for the Rust side: ability x souvenir, then one per augment. 0 = unknown.
import fs from "node:fs";
import { nm, nameToId } from "./lib.mjs";
const abs = fs.readFileSync("data/abilities.txt", "utf8").trim().split("\n"),
  augs = fs
    .readFileSync("data/augs.txt", "utf8")
    .trim()
    .split("\n")
    .map((l) => l.split(" ")),
  op = fs
    .readFileSync("data/openers.txt", "utf8")
    .split("\n")[1]
    .split(" ")
    .map(Number);
const old = fs
  .readFileSync("data/augs0.txt", "utf8")
  .trim()
  .split("\n")
  .map((l) => l.split(" ")[2]);
const C = JSON.parse(
  fs.readFileSync(
    new URL("../../reference/midway/catalog.json", import.meta.url),
  ),
);
const words = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
const labels = new Map(
  JSON.parse(
    fs.readFileSync(new URL("../../public/intelligence.json", import.meta.url)),
  ).cohorts.flatMap((g) => g.rolls.map((r) => [r.key, r.label])),
);
const mix = process.argv.includes("mix");
const names = process.argv.slice(2).filter((x) => x !== "mix");
const J = names
  .filter((n) => n !== "text")
  .map((n) => JSON.parse(fs.readFileSync("data/fit-" + n + ".json")));
const F = Array.from({ length: abs.length * op.length }, () => []),
  A = augs.map(() => []);
for (const j of J)
  for (const h in j) {
    const o = j[h];
    o.openers.forEach((k, r) => {
      const q = op.indexOf(nameToId["item_" + k]);
      if (q < 0) {
        console.log("no id", k);
        return;
      }
      o.abilities.forEach((a, c) =>
        F[abs.indexOf(a) * op.length + q].push(o.fits[r][c]),
      );
    });
    const mine = augs
      .map((a, i) => i)
      .filter(
        (i) =>
          old[i] !== "5" &&
          o.abilities.includes(abs[+augs[i][2]]) &&
          labels.has(augs[i][1]),
      );
    if (mine.length !== o.augments.length) throw Error(h);
    mine.forEach((i, k) => A[i].push(o.augments[k]));
  }
if (names[0] === "text") {
  for (const e of C.filter((e) => e.kind === "souvenir")) {
    const q = op.indexOf(nameToId["item_" + e.key]);
    if (q < 0) continue;
    for (const a of C.filter((x) => x.kind === "ability")) {
      const i = abs.indexOf(a.key.replace(/_dc$/, ""));
      if (i >= 0)
        F[i * op.length + q].push(
          words(e.description ?? "").includes(words(a.name)) ? 3 : 0,
        );
    }
  }
}
const M = new Set();
for (const e of C.filter((e) => e.kind === "souvenir")) {
  const q = op.indexOf(nameToId["item_" + e.key]);
  if (q >= 0)
    for (const a of C.filter((x) => x.kind === "ability")) {
      const i = abs.indexOf(a.key.replace(/_dc$/, ""));
      if (i >= 0 && words(e.description ?? "").includes(words(a.name)))
        M.add(i * op.length + q);
    }
}
const bin = (v) =>
  v.length
    ? Math.max(
        1,
        Math.min(7, Math.round(v.reduce((a, b) => a + b, 0) / v.length) + 4),
      )
    : 0;
fs.writeFileSync(
  "data/fit.txt",
  F.map((v, i) => bin(v) + (mix && M.has(i) ? 8 : 0)).join(" ") +
    "\n" +
    A.map(bin).join(" "),
);
const c = {};
F.map(bin).forEach((x) => (c[x] = (c[x] ?? 0) + 1));
console.log(c);
