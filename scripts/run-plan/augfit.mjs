// Augment values from the cleanest comparison: rolls that show one scroll. Same hero, first souvenir, shop, rarity and win chance; which scroll it is, is luck.
import fs from "node:fs";
import { L, load } from "./lib.mjs";
const D = load("d5");
const P = D.length / L.N;
const vb = fs.readFileSync("data/vpre.f32");
const V = new Float32Array(vb.buffer, vb.byteOffset, vb.length / 4);
const op = fs
  .readFileSync("data/openers.txt", "utf8")
  .split("\n")[1]
  .split(" ")
  .map(Number);
const oi = new Map(op.map((x, i) => [x, i]));
const no = op.length;
const al = fs
  .readFileSync("data/augs.txt", "utf8")
  .trim()
  .split("\n")
  .map((l) => l.split(" "));
const gated = new Set(fs.readFileSync("data/gated.txt", "utf8").split("\n"));
const na = al.length,
  nab = fs.readFileSync("data/abilities.txt", "utf8").trim().split("\n").length;
const [fit, score] = fs
  .readFileSync("data/fit.txt", "utf8")
  .split("\n")
  .map((l) => l.split(" ").map(Number));
const id = new Map(al.map((a, i) => [+a[0], i]));
const kind = al.map((a) => +a[2]);
const sel = [(x) => x[3] <= 1217, (x) => x[3] > 1217][
  process.argv.includes("late") ? 1 : 0
];
// rows
const cap = 9e6;
const R = {
  a: new Uint16Array(cap),
  q: new Float32Array(cap),
  y: new Float32Array(cap),
  pv: new Float32Array(cap),
  l: new Uint8Array(cap),
  o: new Uint8Array(cap),
  h: new Uint8Array(cap),
  five: new Uint8Array(cap),
  fd: new Uint8Array(cap),
  bt: new Uint8Array(cap),
  rd: new Uint8Array(cap),
  st: new Int32Array(cap),
};
let n = 0;
const T = [0, 1].map(() => new Float64Array(na * 4 * 2));
const SM = new Map();
for (let p = 0; p < P; p++) {
  const o = p * L.N;
  const late = D[o + 3] > 1217;
  if (late !== process.argv.includes("late")) continue;
  const h = (D[o + 4] >> 1) & 1,
    g = oi.get(D[o + 7]) ?? 0;
  const fed = {};
  for (let r = 1; r < 14; r++) {
    const v = V[p * 16 + r];
    const b = o + L.oS + r * L.SHOP;
    if (!D[b]) continue;
    const k = Math.min(6, D[b + 28]);
    for (let i = 0; i < k; i++) {
      const a = id.get(D[b + 29 + 3 * i]);
      if (a === undefined) continue;
      const lv = Math.max(0, Math.min(3, D[b + 30 + 3 * i] - 1)),
        bt = D[b + 31 + 3 * i] > 0 ? 1 : 0;
      if (
        k === 1 &&
        D[b + 1] === 1 &&
        v > 0 &&
        kind[a] >= 6 &&
        !gated.has(al[a][1])
      ) {
        T[h][(a * 4 + lv) * 2]++;
        T[h][(a * 4 + lv) * 2 + 1] += bt;
        R.a[n] = a;
        R.l[n] = lv;
        R.rd[n] = r;
        R.o[n] = g;
        R.h[n] = h;
        R.five[n] = D[o + 5] === 5 ? 1 : 0;
        R.fd[n] = Math.min(2, fed[kind[a]] ?? 0);
        R.bt[n] = bt;
        R.y[n] = 100 * (D[o + 1] - v);
        R.pv[n] = 100 * v;
        const key =
          (((D[o] * 200 + g) * 20 + r) * 50 +
            Math.min(9, (v * 10) | 0) * 4 +
            lv) *
            2 +
          h;
        let s = SM.get(key);
        if (s === undefined) SM.set(key, (s = SM.size));
        R.st[n] = s;
        n++;
      }
      if (bt) fed[kind[a]] = (fed[kind[a]] ?? 0) + 1;
    }
  }
}
const ns = SM.size;
for (let j = 0; j < n; j++) {
  const t = T[1 - R.h[j]],
    k = (R.a[j] * 4 + R.l[j]) * 2;
  R.q[j] = (t[k + 1] + 2) / (t[k] + 15);
}
const cnt = new Float64Array(ns);
const cen = (x) => {
  const m = new Float64Array(ns);
  for (let j = 0; j < n; j++) m[R.st[j]] += x[j];
  for (let j = 0; j < n; j++) x[j] -= m[R.st[j]] / cnt[R.st[j]];
  return x;
};
for (let j = 0; j < n; j++) cnt[R.st[j]]++;
cen(R.y);
cen(R.pv);
export function tb(q) {
  return q < 0.03
    ? 0
    : q < 0.06
      ? 1
      : q < 0.1
        ? 2
        : q < 0.15
          ? 3
          : q < 0.2
            ? 4
            : q < 0.3
              ? 5
              : q < 0.4
                ? 6
                : 7;
}
// features: 0 level by rarity, 1 augment, 2 ability x first souvenir, 3 AI fit, 4 AI score, 5 already fed by rarity
const sz = [4, na, nab * no, 8, 8, 12, 8, na * 3, na * 4],
  g0 = [0];
for (const s of sz) g0.push(g0.at(-1) + s);
const nf = g0.at(-1);
const K = 9;
const J = new Int32Array(n * K);
for (let j = 0; j < n; j++) {
  const a = R.a[j],
    c = kind[a] * no + R.o[j];
  J[j * K] = R.l[j];
  J[j * K + 1] = g0[1] + a;
  J[j * K + 2] = g0[2] + c;
  J[j * K + 3] = g0[3] + fit[c];
  J[j * K + 4] = g0[4] + score[a];
  J[j * K + 5] = g0[5] + R.fd[j] * 4 + R.l[j];
  J[j * K + 6] = g0[6] + tb(R.q[j]);
  J[j * K + 7] = g0[7] + a * 3 + (R.rd[j] < 5 ? 0 : R.rd[j] < 9 ? 1 : 2);
  J[j * K + 8] = g0[8] + a * 4 + R.l[j];
}
export { R, n, J, K, nf, g0, na, nab, no, cen, al, kind, fit, score, op };
const buf = new Float64Array(n);
export function pred(w, only) {
  for (let j = 0; j < n; j++) {
    if (only >= 0 && R.h[j] !== only) {
      buf[j] = 0;
      continue;
    }
    let s = 0;
    for (let k = 0; k < K; k++) s += w[J[j * K + k]];
    buf[j] = R.q[j] * s;
  }
  return cen(buf);
}
export function solve(sd, half) {
  const S2 = 2000,
    lam = new Float64Array(nf);
  for (let k = 0; k < K; k++)
    lam.fill(S2 / Math.max(1e-6, sd[k] ?? 0) ** 2, g0[k], g0[k + 1]);
  const use = (j) => half < 0 || R.h[j] === half;
  const At = (x) => {
    const o = new Float64Array(nf);
    for (let j = 0; j < n; j++)
      if (use(j)) {
        const z = R.q[j] * x[j];
        for (let k = 0; k < K; k++) o[J[j * K + k]] += z;
      }
    return o;
  };
  const dg = lam.slice();
  for (let j = 0; j < n; j++)
    if (use(j)) for (let k = 0; k < K; k++) dg[J[j * K + k]] += R.q[j] ** 2;
  const w = new Float64Array(nf);
  let r = At(R.y);
  let z = r.map((x, i) => x / dg[i]),
    p = z.slice(),
    rz = r.reduce((s, x, i) => s + x * z[i], 0);
  const r0 = rz;
  for (let it = 0; it < 40 && rz > 1e-5 * r0; it++) {
    const q = At(pred(p, half));
    let pq = 0;
    for (let i = 0; i < nf; i++) {
      q[i] += lam[i] * p[i];
      pq += p[i] * q[i];
    }
    const al = rz / pq;
    for (let i = 0; i < nf; i++) {
      w[i] += al * p[i];
      r[i] -= al * q[i];
      z[i] = r[i] / dg[i];
    }
    const nz = r.reduce((s, x, i) => s + x * z[i], 0),
      be = nz / rz;
    rz = nz;
    for (let i = 0; i < nf; i++) p[i] = z[i] + be * p[i];
  }
  return w;
}
export function test(ws) {
  const l = new Float64Array(n);
  for (const h of [0, 1]) {
    const x = pred(ws[1 - h], h);
    for (let j = 0; j < n; j++) if (R.h[j] === h) l[j] = x[j];
  }
  return [1, 0].map((f) => {
    let a = 0,
      b = 0,
      c = 0,
      d = 0;
    for (let j = 0; j < n; j++)
      if (R.five[j] === f) {
        a += l[j] * R.y[j];
        b += l[j] ** 2;
        c += (l[j] * R.y[j]) ** 2;
        d += l[j] * R.pv[j];
      }
    return {
      gain: (2 * a - b) / 2000,
      slope: a / b,
      ci: (1.96 * Math.sqrt(c * 1.1)) / b,
      pl: d / b,
    };
  });
}
export const say = (name, sd) => {
  const t = test([solve(sd, 0), solve(sd, 1)]);
  console.log(
    name.padEnd(40),
    t
      .map(
        (x, i) =>
          "AB"[i] +
          " gain " +
          x.gain.toFixed(1) +
          " slope " +
          x.slope.toFixed(2) +
          " ±" +
          x.ci.toFixed(2) +
          " placebo " +
          x.pl.toFixed(2),
      )
      .join(" | "),
  );
};
if (process.argv[1].endsWith("augfit.mjs")) {
  console.log("rows", n, "strata", ns);
  const z = 1e-6;
  for (const l of process.argv[2].split(";")) {
    const sd = l.split(",").map(Number);
    say(l, sd);
  }
}
