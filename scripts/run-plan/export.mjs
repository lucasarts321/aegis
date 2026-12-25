// Pack the fitted values and the shop's draw into one small file for the app. Arg: tau file, output.
import fs from "node:fs";
const [T = "data/taux.f64", OUT = "data/run-model.json"] =
  process.argv.slice(2);
const HALF = process.argv[4] ?? "";
const { nm, nameToId, rev } = await import("./lib.mjs");
const L = fs.readFileSync("data/items.txt", "utf8").trim().split("\n");
const [nc, n] = L[0].split(" ").map(Number);
const rows = L.slice(1).map((l) => {
  const f = l.split(" ");
  return [+f[0], f[1], +f[2], f[3] === "-" ? [] : f[3].split(",").map(Number)];
});
const F64 = (f) => {
    const b = fs.readFileSync(f);
    return new Float64Array(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
    );
  },
  F32 = (f) => {
    const b = fs.readFileSync(f);
    return new Float32Array(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
    );
  };
const t = F64(T);
const gen = nc * 3 + nc * 33 + nc * 3;
const w = F32("data/offers_lite.f32");
const NUM = 21,
  NS = 14 + 33 + NUM * 3 + 128 + 33,
  np = NS + n + 43;
const cols = [...Array(47).keys()];
for (let f = 0; f < 3; f++)
  for (const i of [0, 1, 2, 7, 8, 9, 11, 14]) cols.push(47 + f * NUM + i);
for (let i = 0; i < n + 36; i++) cols.push(NS + i);
// a constant per card may be shifted freely: centre so that 16 bits are plenty
const q = new Int16Array(nc * cols.length);
const S = 1000;
for (let x = 0; x < nc; x++)
  cols.forEach((c, j) => {
    q[x * cols.length + j] = Math.max(
      -32767,
      Math.min(32767, Math.round(w[x * np + c] * S)),
    );
  });
const v = new Int16Array(gen + 42);
for (let j = 0; j < v.length; j++) v[j] = Math.round(t[j] * 1e5);
// pairs: card with first souvenir, card with hero and stage, card with an owned card. Steps of 0.05 points.
const ops = fs
  .readFileSync("data/openers.txt", "utf8")
  .split("\n")[1]
  .split(" ")
  .map(Number);
const no = ops.length;
const pairs = new Int8Array(nc * no + nc * 99 + nc * nc);
const g5 = gen + 42;
if (t.length !== g5 + pairs.length)
  throw Error("layout " + t.length + " " + (g5 + pairs.length));
for (let j = 0; j < pairs.length; j++)
  pairs[j] = Math.max(-127, Math.min(127, Math.round(t[g5 + j] * 2000)));
// augments (augfit.mjs): one value per roll, one per ability with a first souvenir, and what is already on the ability
const A = F64("data/augc" + HALF + ".f64");
const [fits] = fs
  .readFileSync("data/fit.txt", "utf8")
  .split("\n")
  .map((l) => l.split(" ").map(Number));
const abil = fs.readFileSync("data/abilities.txt", "utf8").trim().split("\n");
const nab = abil.length;
const gated = new Set(fs.readFileSync("data/gated.txt", "utf8").split("\n"));
const al = fs
  .readFileSync("data/augs.txt", "utf8")
  .trim()
  .split("\n")
  .map((l) => l.split(" "));
const na = al.length;
const G = [
  0,
  4,
  4 + na,
  4 + na + nab * no,
  12 + na + nab * no,
  20 + na + nab * no,
];
const take = fs.readFileSync("data/augtake.txt", "utf8").split(" ").map(Number);
const augments = {};
al.forEach((a, i) => {
  if (+a[2] < 6 || gated.has(a[1])) return;
  augments[a[1]] = [
    +a[2] - 6,
    Math.round(10 * (A[G[1] + i] + A[G[5] + 12 + take[i]])) / 10,
  ];
});
const fitm = new Int8Array((nab - 6) * no);
for (let b = 6; b < nab; b++)
  for (let o = 0; o < no; o++)
    fitm[(b - 6) * no + o] = Math.max(
      -127,
      Math.min(
        127,
        Math.round(20 * (A[G[2] + b * no + o] + A[G[3] + fits[b * no + o]])),
      ),
    );
const again = [0, 1, 2].map((f) =>
  [0, 1, 2, 3].map((l) => Math.round(100 * (A[l] + A[G[5] + f * 4 + l])) / 100),
);
const heroes = Object.fromEntries(
  fs
    .readFileSync("data/heroes.txt", "utf8")
    .trim()
    .split("\n")
    .map((l) => l.trim().split(" "))
    .map(([a, b]) => [b, +a]),
);
const b64 = (a) =>
  Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
fs.writeFileSync(
  OUT,
  JSON.stringify({
    openers: ops.map((x) => nm(x).replace("~", "dark_carnival_")),
    pairs: b64(pairs),
    augments,
    abilities: abil.slice(6),
    fits: b64(fitm),
    again,
    cards: nc,
    columns: cols.length,
    items: rows.map((r) => [r[1], r[2], r[3]]),
    heroes,
    values: b64(v),
    draw: b64(q),
  }),
);
console.log(OUT, fs.statSync(OUT).size);
// The app knows heroes by their display name.
{
  const { loadCatalog } = await import("../plans/catalog.mjs");
  const m = JSON.parse(fs.readFileSync(OUT));
  const by = Object.fromEntries(
    loadCatalog()
      .filter((e) => e.kind === "hero")
      .map((e) => [e.key, e.name]),
  );
  m.heroes = Object.fromEntries(
    Object.entries(m.heroes).map(([k, v]) => [by[k] ?? k, v]),
  );
  fs.writeFileSync(OUT, JSON.stringify(m));
}
