// Compact item table for the Rust side: idx, id, name, full cost, owned-part relation.
import fs from "node:fs";
import { L, load, ids, nm, nameToId, rev } from "./lib.mjs";
const S = new URL("../../src/", import.meta.url).href;
const { fullRecipes: F } = await import(S + "recipes.ts");
const cost = JSON.parse(
  fs.readFileSync(new URL("../../src/part-costs.json", import.meta.url)),
);
const D = load("d5");
const P = D.length / L.N;
const cnt = {};
for (let p = 0; p < P; p += 5)
  for (let r = 1; r < 14; r++)
    for (let i = 0; i < 14; i++) {
      const x = D[p * L.N + L.oS + r * L.SHOP + 3 + i];
      if (x) cnt[x] = (cnt[x] ?? 0) + 1;
    }
const cards = Object.entries(cnt)
  .filter((x) => x[1] > 50)
  .map((x) => nm(+x[0]));
const all = new Set([
  ...cards,
  ...Object.keys(F),
  ...Object.values(F).flat(2),
  ...Object.keys(cost),
]);
const memo = {};
const price = (k) =>
  (memo[k] ??=
    (F[k]?.length
      ? Math.min(...F[k].map((q) => q.reduce((a, x) => a + price(x), 0)))
      : cost[k]) ?? 1000);
const deep = (k, d = 0, s = new Set()) => {
  if (d < 6)
    for (const q of F[k] ?? [])
      for (const y of q)
        if (!s.has(y)) {
          s.add(y);
          deep(y, d + 1, s);
        }
  return s;
};
const list = [...cards, ...[...all].filter((x) => !cards.includes(x))];
const ix = Object.fromEntries(list.map((k, i) => [k, i]));
fs.writeFileSync(
  "data/items.txt",
  cards.length +
    " " +
    list.length +
    "\n" +
    list
      .map((k) =>
        [
          (ids && nameToId["item_" + k]) || 0,
          k,
          Math.round(price(k)),
          [...deep(k)]
            .map((x) => ix[x])
            .filter((x) => x !== undefined)
            .join(",") || "-",
        ].join(" "),
      )
      .join("\n"),
);
const day = {};
for (let p = 0; p < P; p += 4) {
  const d = D[p * L.N + 3];
  day[d] = (day[d] ?? 0) + 1;
}
console.log(cards.length, list.length, JSON.stringify(day));
console.log(
  list
    .slice(0, 112)
    .map((k) => k + ":" + price(k))
    .join(" "),
);
fs.writeFileSync(
  "data/heroes.txt",
  Object.entries(rev("hero"))
    .map((x) => x.join(" "))
    .join("\n"),
);
const scr = new Set();
for (let p = 0; p < P; p += 3)
  for (let r = 1; r < 14; r++)
    for (let i = 0; i < 6; i++) {
      const x = D[p * L.N + L.oS + r * L.SHOP + 29 + 3 * i];
      if (x) scr.add(x);
    }
fs.writeFileSync(
  "data/scrolls.txt",
  [...scr]
    .map((x) => x + " " + nm(x).replace("~affix_", "").replace("~", ""))
    .join("\n"),
);
console.log(
  "augment kinds",
  scr.size,
  [...scr]
    .slice(0, 400)
    .map(nm)
    .filter((x) => !/affix_[a-z_]+_(dc_)?[A-Z]/.test(x))
    .slice(0, 60)
    .join(" "),
);
