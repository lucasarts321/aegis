// Souvenir dealer and first souvenir as lotteries: effect of being shown X, then per pick. Clean check on halves.
import fs from "node:fs";
import { L, load, rev, nm, nameToId } from "./lib.mjs";
const D = load("d5");
const P = D.length / L.N;
const npc = rev("npc"),
  opt = rev("opt"),
  hero = rev("hero");
const b = fs.readFileSync("data/vpre.f32");
const V = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
let pat = {},
  n = 0;
const pos = {};
const cell = {};
for (let p = 0; p < P; p++) {
  const o = p * L.N;
  if (D[o + 3] > 1217) continue;
  for (let i = 0; i < L.DLGS; i++) {
    const e = o + L.oD + i * L.DLG;
    if (!D[e + 1]) break;
    if (npc[D[e + 1]] !== "SouvenirDealer") continue;
    n++;
    const r = D[e];
    const off = [];
    for (let j = 3; j < 8; j++) if (D[e + j]) off.push(opt[D[e + j]]);
    const k = off
      .map((x) => (/relic/.test(x) ? "S" : x))
      .sort()
      .join("+");
    pat[r + " " + k] = (pat[r + " " + k] ?? 0) + 1;
  }
}
console.log(
  n,
  Object.entries(pat)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12),
);
// lottery per hero x round: shown X vs not
const Y = [],
  R = {};
for (let p = 0; p < P; p++) {
  const o = p * L.N;
  if (D[o + 3] > 1217) continue;
  const h = (D[(p - (p % 4)) * L.N + 4] >> 1) & 1;
  let ups = 0;
  for (let u = 0; u < 128; u++)
    ups += Math.sqrt(
      Math.max(0, D[(p - (p % 4) + ((p + 1) % 4)) * L.N + L.oU + u]),
    );
  for (let i = 0; i < L.DLGS; i++) {
    const e = o + L.oD + i * L.DLG;
    if (!D[e + 1]) break;
    const N = npc[D[e + 1]];
    const r = D[e];
    if (N !== "SouvenirDealer" && !(N === "DoorPrize" && r === 0)) continue;
    const v = V[p * 16 + Math.max(1, r)];
    if (!(v > 0)) continue;
    const ph = r === 0 ? 0 : 1;
    const vv = r === 0 ? V[p * 16] : v;
    const off = [];
    for (let j = 3; j < 8; j++)
      if (D[e + j] && /relic/.test(opt[D[e + j]])) off.push(D[e + j]);
    if (off.length < 2) continue;
    const pk = D[e + 2];
    const s = (R[D[o] + "|" + ph] ??= { n: 0, y: 0, v: 0, u: 0, k: {} });
    // for the first pick the win chance must not know the pick: use a hero mean
    const y = ph ? D[o + 1] - vv : D[o + 1];
    s.n++;
    s.y += y;
    s.v += ph ? vv : 0;
    s.u += ups;
    for (const x of off) {
      const t = (s.k[x] ??= [[0, 0], [0, 0], 0, 0, 0, 0]);
      t[h][0]++;
      t[h][1] += y;
      t[2] += +(pk === x);
      t[3] += ph ? vv : 0;
      t[4] += ups;
      t[5] += pk === x ? y : 0;
    }
  }
}
for (const ph of [0, 1]) {
  const out = [];
  let zz = 0,
    pz = 0,
    uz = 0,
    c = 0,
    ab = 0,
    aa = 0,
    bb = 0;
  for (const k in R) {
    const [h, q] = k.split("|");
    if (+q !== ph) continue;
    const s = R[k];
    const m = s.y / s.n;
    for (const x in s.k) {
      const t = s.k[x];
      const N = t[0][0] + t[1][0];
      if (N < 200) continue;
      const S = t[0][1] + t[1][1];
      const o = (s.y - S) / (s.n - N);
      const d = S / N - o;
      const se = (ph ? 0.42 : 0.49) * Math.sqrt(1 / N + 1 / (s.n - N));
      zz += (d / se) ** 2;
      c++;
      const dv = t[3] / N - (s.v - t[3]) / (s.n - N);
      pz += (dv / (0.25 * Math.sqrt(1 / N + 1 / (s.n - N)))) ** 2;
      const du = t[4] / N - (s.u - t[4]) / (s.n - N);
      uz += (du / (18 * Math.sqrt(1 / N + 1 / (s.n - N)))) ** 2;
      const a = t[0][1] / t[0][0] - m,
        bq = t[1][1] / t[1][0] - m;
      const w = N;
      ab += w * a * bq;
      aa += w * a * a;
      bb += w * bq * bq;
      out.push([
        hero[h],
        nm(nameToId[opt[x]]).replace("~relic_", ""),
        d,
        se,
        t[2] / N,
        t[5] / t[2] - m,
      ]);
    }
  }
  console.log(
    ph ? "\nSOUVENIR DEALER" : "\nFIRST SOUVENIR",
    "cells",
    c,
    "outcome chi2",
    (zz / c).toFixed(2),
    "placebo win chance",
    (pz / c).toFixed(2),
    "placebo mates accounts",
    (uz / c).toFixed(2),
    "halves r",
    (ab / Math.sqrt(aa * bb)).toFixed(2),
  );
  // empirical-Bayes size of true differences
  const w = out.map((x) => 1 / x[3] ** 2);
  const sw = w.reduce((a, b) => a + b);
  const tau2 = Math.max(
    0,
    (out.reduce((a, x, i) => a + w[i] * x[2] ** 2, 0) - out.length) / sw,
  );
  console.log(
    "true spread of offer effects",
    (100 * Math.sqrt(tau2)).toFixed(2),
    "points",
  );
  for (const x of out) x.push((x[2] * tau2) / (tau2 + x[3] ** 2));
  out.sort((a, b) => b[6] - a[6]);
  const f = (x) =>
    `${x[0]} ${x[1]} shown ${(100 * x[2]).toFixed(1)}±${(196 * x[3]).toFixed(1)}, picked ${(100 * x[4]).toFixed(0)}%, naive ${(100 * x[5]).toFixed(1)}`;
  console.log(out.slice(0, 12).map(f).join("\n"));
  console.log("...\n" + out.slice(-8).map(f).join("\n"));
  fs.writeFileSync("data/souv" + ph + ".json", JSON.stringify(out));
}
