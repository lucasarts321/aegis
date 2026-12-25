// Observational: at equal state before the shop, how do runs end that put gold in loose parts, in finished items, or kept it?
import fs from "node:fs";
import { L, load } from "./lib.mjs";
const D = load("d5");
const P = D.length / L.N;
const vb = fs.readFileSync("data/vpre.f32");
const V = new Float32Array(vb.buffer, vb.byteOffset, vb.length / 4);
const T = new Map();
const rows = fs
  .readFileSync("data/items.txt", "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((l) => l.split(" "));
rows.forEach((f, i) => {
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
const K = 6;
const acc = {};
const cnt = {};
for (let p = 0; p < P; p += 2) {
  const o = p * L.N;
  for (const r of [1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13]) {
    const v = V[p * 16 + r];
    if (!(v > 0)) continue;
    const z = o + L.oR + (r - 1) * L.ROUND;
    if (!D[z + 15] || !D[z + L.ROUND + 15]) continue;
    const a = gear(o, r - 1),
      b = gear(o, r);
    const left = [...a];
    const nw = [];
    for (const x of b) {
      const k = left.findIndex((y) => y.i === x.i);
      if (k >= 0) left.splice(k, 1);
      else nw.push(x);
    }
    let loose = 0,
      n = 0,
      fin = 0,
      start = 0;
    for (const x of nw) {
      const used = left
        .filter((y) => x.deep.includes(y.i))
        .reduce((s, y) => s + y.c, 0);
      const c = Math.max(0, x.c - used);
      if (x.deep.length) fin += c;
      else {
        const goes = b.some((y) => y !== x && 0);
        loose += c;
        n++;
      }
    }
    const kept = D[z + L.ROUND + 2] * 4;
    const s = r < 5 ? 0 : r < 9 ? 1 : 2;
    const q = (acc[s] ??= {
      XX: Array.from({ length: 8 }, () => new Float64Array(8)),
      Xy: new Float64Array(8),
      n: 0,
    });
    const x = [
      1,
      loose / 1000,
      fin / 1000,
      kept / 1000,
      v - 0.5,
      (v - 0.5) ** 2,
      b.length / 6,
      D[z + 1] / 2500,
    ];
    const y = (D[o + 1] - v) * 100;
    for (let i = 0; i < 8; i++) {
      q.Xy[i] += x[i] * y;
      for (let j = 0; j < 8; j++) q.XX[i][j] += x[i] * x[j];
    }
    q.n++;
    const c = (cnt[s] ??= [0, 0, 0, 0]);
    c[0]++;
    if (n >= 1) c[1]++;
    if (n >= 3) c[2]++;
    if (n >= 4) c[3]++;
  }
}
const inv = (A) => {
  const n = A.length;
  const M = A.map((r, i) => [
    ...r,
    ...Array.from({ length: n }, (_, j) => +(i === j)),
  ]);
  for (let i = 0; i < n; i++) {
    const p = M[i][i];
    for (let j = 0; j < 2 * n; j++) M[i][j] /= p;
    for (let k = 0; k < n; k++)
      if (k !== i) {
        const f = M[k][i];
        for (let j = 0; j < 2 * n; j++) M[k][j] -= f * M[i][j];
      }
  }
  return M.map((r) => r.slice(n));
};
for (const s in acc) {
  const q = acc[s];
  const I = inv(q.XX);
  const b = I.map((r) => r.reduce((a, x, i) => a + x * q.Xy[i], 0));
  const se = (i) => 1.96 * Math.sqrt(I[i][i]) * 43 * 1.6;
  console.log(
    ["early", "mid", "late"][s],
    q.n,
    "shops. win points per 1,000 gold, same state before: loose parts",
    b[1].toFixed(2),
    "±" + se(1).toFixed(2),
    "finished",
    b[2].toFixed(2),
    "±" + se(2).toFixed(2),
    "kept",
    b[3].toFixed(2),
    "±" + se(3).toFixed(2),
    "| players ending a shop with 1+/3+/4+ new loose parts",
    cnt[s]
      .slice(1)
      .map((x) => ((100 * x) / cnt[s][0]).toFixed(1) + "%")
      .join(" "),
  );
}
