// Real shops with 2,500+ gold, at most three items and an affordable card: how runs ended when players bought a finished item or kept the gold.
import fs from "node:fs";
import { L, load } from "./lib.mjs";
const D = load("d5");
const P = D.length / L.N;
const vb = fs.readFileSync("data/vpre.f32");
const V = new Float32Array(vb.buffer, vb.byteOffset, vb.length / 4);
const T = new Map();
fs.readFileSync("data/items.txt", "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .forEach((l, i) => {
    const f = l.split(" ");
    if (+f[0] > 0)
      T.set(+f[0], {
        i,
        c: +f[2],
        deep: f[3] === "-" ? [] : f[3].split(",").map(Number),
      });
  });
const gear = (o, r) => {
  const a = [];
  const z = o + L.oR + r * L.ROUND;
  for (let i = 0; i < 9; i++) {
    const x = T.get(D[z + 6 + i]);
    if (x) a.push(x);
  }
  return a;
};
const R = {};
for (let p = 0; p < P; p++) {
  const o = p * L.N;
  for (const r of [3, 5, 6, 7, 8, 10, 11, 12]) {
    const v = V[p * 16 + r];
    if (!(v > 0)) continue;
    const z = o + L.oR + (r - 1) * L.ROUND,
      w = z + L.ROUND;
    if (!D[z + 15] || !D[w + 15]) continue;
    const a = gear(o, r - 1),
      b = gear(o, r);
    const s = r < 5 ? "early" : r < 9 ? "mid" : "late";
    if (a.length > 3) continue;
    const own = a.map((y) => y.i);
    const worn = (x) => x.reduce((q, y) => q + y.c, 0);
    const spent = worn(b) - worn(a);
    const kept = D[w + 2] * 4;
    const had = kept + Math.max(0, spent);
    if (had < 2500) continue;
    const cards = [];
    for (let i = 0; i < 14; i++) {
      const x = T.get(D[o + L.oS + r * L.SHOP + 3 + i]);
      if (
        x &&
        x.i < 112 &&
        x.c -
          a.filter((y) => x.deep.includes(y.i)).reduce((q, y) => q + y.c, 0) <=
          had
      )
        cards.push(x);
    }
    if (!cards.length) continue;
    const fin = b.some((y) => y.deep.length && !own.includes(y.i));
    const k =
      s +
      (fin
        ? " bought a finished item"
        : spent > 300
          ? " bought parts only"
          : " bought nothing");
    const q = (R[k] ??= [0, 0, 0, 0, 0]);
    const y = 100 * (D[o + 1] - v);
    q[0]++;
    q[1] += y;
    q[2] += y * y;
    q[3] += v;
    q[4] += had;
  }
}
for (const k of Object.keys(R).sort()) {
  const q = R[k];
  const m = q[1] / q[0];
  console.log(
    k.padEnd(30),
    String(q[0]).padStart(8),
    "won",
    (m > 0 ? "+" : "") + m.toFixed(2),
    "±" +
      (
        ((1.96 * Math.sqrt(q[2] / q[0] - m * m)) / Math.sqrt(q[0])) *
        1.3
      ).toFixed(2),
    "points against expected",
    " chance before",
    ((100 * q[3]) / q[0]).toFixed(0) + "%",
    " gold",
    (q[4] / q[0]).toFixed(0),
  );
}
