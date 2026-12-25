// Is the packed draw right on days it never saw, one shop at a time and three shops ahead?
import fs from "node:fs";
import { L, load, rev, nm } from "./lib.mjs";
const D = load("d5");
const P = D.length / L.N;
const { runPlanner, shopRounds, dice } = await import("../../src/run-plan.ts");
const m = JSON.parse(fs.readFileSync("data/run-model.json"));
const e = runPlanner(m);
const nc = e.nc;
const byId = new Map();
fs.readFileSync("data/items.txt", "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .forEach((l, i) => {
    const d = +l.split(" ")[0];
    if (d > 0) byId.set(d, i);
  });
const pick = [];
for (let p = 0; p < P; p++)
  if (D[p * L.N + 3] > 1217 && p % 3 === 0) pick.push(p);
const state = (p, r) => {
  const o = p * L.N,
    z = o + L.oR + (r - 1) * L.ROUND;
  if (!D[z + 15] || !D[z + L.ROUND + 15]) return;
  let inc = 0;
  const g = p - (p % 4);
  for (let q = g; q < g + 4; q++)
    if (q !== p) {
      const s = q * L.N + L.oR + r * L.ROUND;
      inc = Math.max(inc, (D[s + 1] - D[s - L.ROUND + 1]) * 4);
    }
  const owned = [];
  for (let i = 0; i < 9; i++) {
    const x = byId.get(D[z + 6 + i]);
    if (x !== undefined) owned.push(x);
  }
  const last = new Int8Array(nc),
    took = new Uint8Array(nc);
  for (let k = 1; k < r; k++) {
    const b = o + L.oS + k * L.SHOP;
    if (D[b + 1] < 1) continue;
    for (let i = 0; i < 14; i++) {
      const x = byId.get(D[b + 3 + i]);
      if (x < nc) {
        last[x] = k;
        if ((D[b + 17] >> i) & 1) took[x] = 1;
      }
    }
  }
  const b = o + L.oS + (r - 1) * L.SHOP;
  const show = [];
  for (const i of [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21,
  ]) {
    const x = byId.get(D[b + i]);
    if (x < nc) show.push(x);
  }
  return {
    round: r,
    gold: D[z + 2] * 4 + Math.min(8000, Math.max(0, inc)),
    inc,
    owned,
    last,
    took,
    show,
  };
};
const news = (p, r) => {
  const b = p * L.N + L.oS + r * L.SHOP;
  if (!D[b] || D[b + 1] < 1) return;
  const s = new Set();
  for (let i = 0; i < 14; i++) {
    const x = byId.get(D[b + 3 + i]);
    if (x < nc) s.add(x);
  }
  return s;
};
const bins = (n) => Array.from({ length: n }, () => [0, 0, 0]);
const A = bins(11),
  B = bins(11);
let ll = 0,
  lb = 0,
  c = 0,
  base = 0;
const R = dice(5);
const t0 = Date.now();
let t = 0;
for (const p of pick) {
  if (Date.now() - t0 > 25000) break;
  for (const r of [2, 5, 8, 10]) {
    const s = state(p, r);
    const nw = news(p, r);
    if (!s || !nw?.size) continue;
    const h = D[p * L.N];
    e.weights(h, s);
    const w = [...e.w];
    const S = w.reduce((a, b) => a + b);
    let l = nw.size / S;
    for (let i = 0; i < 8; i++) {
      let f = 0,
        g = 0;
      for (const x of w) {
        const q = Math.exp(-l * x);
        f += 1 - q;
        g += x * q;
      }
      l += (nw.size - f) / g;
    }
    for (let x = 0; x < nc; x++)
      if (w[x]) {
        const q = 1 - Math.exp(-l * w[x]);
        const b = A[Math.min(10, (q * 20) | 0)];
        b[0] += q;
        b[1] += nw.has(x);
        b[2]++;
      }
    // three shops ahead: play from this shop with what was really bought here, then our own buyer; count how often each card turns up
    const i = shopRounds.indexOf(r);
    const nx = shopRounds.slice(i + 1, i + 4);
    if (nx.length < 3) continue;
    const real = nx.map((k) => news(p, k));
    if (real.some((x) => !x)) continue;
    const at = state(p, r + 1);
    if (!at) continue;
    const seen = new Set(real.flatMap((x) => [...x]));
    const hit = new Float64Array(nc);
    const T = 40;
    t++;
    for (let k = 0; k < T; k++) {
      let q = {
        ...at,
        last: at.last.slice(),
        took: at.took.slice(),
        gold: at.gold - at.inc,
      };
      nx.forEach((rr, j) => {
        q.round = rr;
        q.gold +=
          [1340, 1560, 2610, 2240, 2590, 2880, 3040, 3400, 3510, 3160][i + j] *
          Math.exp(0.3 * (R() + R() + R() - 1.5) * 2);
        e.weights(h, q);
        const luck = Float64Array.from({ length: nc }, () => -Math.log(R()));
        const cards = e.deal(luck, real[j].size);
        for (const x of cards)
          ((hit[x] += q["h" + x] ? 0 : 1), (q["h" + x] = 1));
        // an ordinary buyer: cheapest gap first, now and then
        const got = [];
        let g = q.gold;
        let own = q.owned;
        for (const x of cards.sort(() => R() - 0.5)) {
          if (e.price(x, own) <= g && R() < 0.55 && own.length < 9) {
            g -= e.price(x, own);
            own = e.buy(own, x);
            got.push(x);
          }
        }
        e.apply(h, q, cards, got);
      });
    }
    for (let x = 0; x < nc; x++) {
      if (at.show.includes(x)) continue;
      const q = (hit[x] + 0.15) / (T + 1);
      const y = seen.has(x);
      const b = B[Math.min(10, (q * 20) | 0)];
      b[0] += q;
      b[1] += y;
      b[2]++;
      ll -= y ? Math.log(q) : Math.log(1 - Math.min(0.999, q));
      c++;
      base += y;
    }
  }
}
const show = (b) =>
  b
    .filter((x) => x[2] > 300)
    .map(
      (x) =>
        ((100 * x[0]) / x[2]).toFixed(1) +
        "->" +
        ((100 * x[1]) / x[2]).toFixed(1),
    )
    .join("  ");
console.log("next shop   ", show(A));
console.log("three shops ", show(B));
const q = base / c;
console.log(
  "log loss",
  (ll / c).toFixed(4),
  "flat",
  (-(q * Math.log(q) + (1 - q) * Math.log(1 - q))).toFixed(4),
  t,
  "cases",
  ((Date.now() - t0) / 1000).toFixed(0) + "s",
);
