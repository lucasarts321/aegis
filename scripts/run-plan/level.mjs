// What is an average augment worth against its gold? Rolls that show one scroll: some scrolls are taken far more often than others,
// and which one shows is luck. y = c*q + s*q*(value - mean). q and value from the other half of the games.
import fs from "node:fs";
import { L, load } from "./lib.mjs";
const D = load("d5");
const P = D.length / L.N;
const vb = fs.readFileSync("data/vpre.f32");
const V = new Float32Array(vb.buffer, vb.byteOffset, vb.length / 4);
const M = ["_a", "_b"].map((h) => {
  const m = JSON.parse(fs.readFileSync("data/run-model" + h + ".json"));
  m.F = Int8Array.from(Buffer.from(m.fits, "base64"));
  return m;
});
const op = fs
  .readFileSync("data/openers.txt", "utf8")
  .split("\n")[1]
  .split(" ")
  .map(Number);
const oi = new Map(op.map((x, i) => [x, i]));
const no = op.length;
const raw = process.argv.includes("norelic");
const A = {};
fs.readFileSync("data/augs.txt", "utf8")
  .trim()
  .split("\n")
  .forEach((l, i) => {
    const f = l.split(" ");
    A[f[0]] = { i, name: f[1], kind: +f[2], e: M.map((m) => m.augments[f[1]]) };
  });
const rows = [];
const take = [new Map(), new Map()];
for (let p = 0; p < P; p++) {
  const o = p * L.N;
  if (D[o + 3] > 1217) continue;
  const h = (D[o + 4] >> 1) & 1;
  const g = oi.get(D[o + 7]) ?? -1;
  const fed = {};
  for (let r = 1; r < 14; r++) {
    const v = V[p * 16 + r];
    const b = o + L.oS + r * L.SHOP;
    if (!D[b]) continue;
    const k = Math.min(6, D[b + 28]);
    let first = D[b + 1] === 1 && k === 1 && v > 0;
    for (let i = 0; i < k; i++) {
      const a = A[D[b + 29 + 3 * i]];
      const lv = Math.max(0, Math.min(3, D[b + 30 + 3 * i] - 1)),
        bt = D[b + 31 + 3 * i] > 0 ? 1 : 0;
      if (first && a && a.e[0]) {
        const key = a.i * 4 + lv;
        const t = take[h];
        const z = t.get(key) ?? [0, 0];
        z[0]++;
        z[1] += bt;
        t.set(key, z);
        rows.push(
          D[o],
          r,
          Math.min(9, (v * 10) | 0),
          lv,
          key,
          h,
          D[o + 1] - v,
          g,
          Math.min(2, fed[a.kind] ?? 0),
          bt,
          D[o + 5] === 5 ? 1 : 0,
          v,
        );
      }
      if (bt && a) fed[a.kind] = (fed[a.kind] ?? 0) + 1;
    }
  }
}
const KEY = (q) =>
  ((rows[q] * 200 + rows[q + 7] + 1) * 20 + rows[q + 1]) * 50 +
  rows[q + 2] * 4 +
  rows[q + 3];
const W = 12,
  n = rows.length / W;
console.log("rolls with one measured ability augment", n);
const inv = {};
for (const k in A) inv[A[k].i] = A[k];
for (const CENTRE of [0, 1])
  for (const model of [0, 1]) {
    const S = new Map();
    const X = new Float64Array(n),
      Y = new Float64Array(n);
    let mw = 0,
      mv = 0;
    for (let j = 0; j < n; j++) {
      const q = j * W,
        h = rows[q + 5];
      const z = take[1 - h].get(rows[q + 4]) ?? [0, 0];
      const Q = (z[1] + 2) / (z[0] + 15);
      const m = M[model ? h : 1 - h];
      const a = inv[rows[q + 4] >> 2].e[model ? h : 1 - h];
      const val =
        a[1] +
        (rows[q + 7] < 0 ? 0 : m.F[a[0] * no + rows[q + 7]] / 20) +
        m.again[rows[q + 8]][rows[q + 3]];
      X[j] = Q;
      Y[j] = Q * val;
      mw += Q;
      mv += Q * val;
    }
    const mean = mv / mw;
    const G = new Map();
    const gk = (j) => rows[j * W] * 1000 + rows[j * W + 7] + 1;
    for (let j = 0; j < n; j++) {
      let e = G.get(gk(j));
      if (!e) G.set(gk(j), (e = [0, 0]));
      e[0] += X[j];
      e[1] += Y[j];
    }
    let sp = 0,
      sq = 0;
    for (let j = 0; j < n; j++) {
      const e = G.get(gk(j));
      const m = e[1] / e[0];
      sp += X[j] * (m - mean) ** 2;
      sq += X[j] * (Y[j] / X[j] - m) ** 2;
      Y[j] -= X[j] * (CENTRE ? m : mean);
    }
    console.log(
      "  spread between hero+opener",
      Math.sqrt(sp / mw).toFixed(2),
      "within",
      Math.sqrt(sq / mw).toFixed(2),
    );
    for (let j = 0; j < n; j++) {
      const q = j * W;
      const key = KEY(q);
      let e = S.get(key);
      if (!e) S.set(key, (e = [0, 0, 0, 0, 0]));
      e[0]++;
      e[1] += X[j];
      e[2] += Y[j];
      e[3] += rows[q + 6];
      e[4] += rows[q + 11];
    }
    let a = 0,
      b = 0,
      c = 0,
      d = 0,
      f = 0,
      yy = 0,
      pd = 0,
      pf = 0,
      tk = 0;
    for (let j = 0; j < n; j++) {
      const q = j * W;
      const e = S.get(KEY(q));
      const x = X[j] - e[1] / e[0],
        y = Y[j] - e[2] / e[0],
        t = 100 * (rows[q + 6] - e[3] / e[0]),
        pv = 100 * (rows[q + 11] - e[4] / e[0]);
      a += x * x;
      b += x * y;
      c += y * y;
      d += x * t;
      f += y * t;
      yy += t * t;
      pd += x * pv;
      pf += y * pv;
      tk += x * rows[q + 9];
    }
    const det = a * c - b * b,
      s2 = (yy / n) * 1.6;
    console.log(
      CENTRE ? "centred" : "global",
      model ? "own half" : "other half",
      "mean model value",
      mean.toFixed(2),
      "| level net of price",
      ((d * c - f * b) / det).toFixed(2),
      "±",
      (1.96 * Math.sqrt((s2 * c) / det)).toFixed(2),
      "| slope of differences",
      ((f * a - d * b) / det).toFixed(2),
      "±",
      (1.96 * Math.sqrt((s2 * a) / det)).toFixed(2),
      "| before: level",
      ((pd * c - pf * b) / det).toFixed(2),
      "slope",
      ((pf * a - pd * b) / det).toFixed(2),
      "| taken per predicted",
      (tk / a).toFixed(2),
    );
  }
