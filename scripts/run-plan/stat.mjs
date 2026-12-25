// typical run: income per shop, cards per roll, levels, what is spent on what
import { L, load } from "./lib.mjs";
const D = load("d5");
const P = D.length / L.N;
const q = (a, f) => a.sort((x, y) => x - y)[Math.floor(a.length * f)];
for (const r of [1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13]) {
  const inc = [],
    carry = [],
    lv = [],
    k = {},
    left = [];
  for (let p = 0; p < P; p += 11) {
    const o = p * L.N;
    const z = o + L.oR + (r - 1) * L.ROUND;
    const n = z + L.ROUND;
    const b = o + L.oS + r * L.SHOP;
    if (!D[z + 15] || !D[n + 15] || !D[b]) continue;
    let i = 0;
    const g = p - (p % 4);
    for (let m = g; m < g + 4; m++)
      if (m !== p) {
        const s = m * L.N + L.oR + r * L.ROUND;
        i = Math.max(i, (D[s + 1] - D[s - L.ROUND + 1]) * 4);
      }
    inc.push(i);
    carry.push(D[z + 2] * 4);
    left.push(D[n + 2] * 4);
    lv.push(D[n]);
    if (D[b + 1] === 1) {
      const c = D[b + 2];
      k[c] = (k[c] ?? 0) + 1;
    }
  }
  const s = Object.values(k).reduce((a, b) => a + b, 0);
  console.log(
    r,
    "income",
    [0.1, 0.5, 0.9].map((f) => q(inc, f)).join("/"),
    "mean",
    Math.round(inc.reduce((a, b) => a + b) / inc.length),
    "carry",
    [0.1, 0.5, 0.9].map((f) => q(carry, f)).join("/"),
    "left",
    q(left, 0.5),
    "level",
    q(lv, 0.5),
    "cards in a single roll",
    Object.entries(k)
      .map((x) => x[0] + ":" + (x[1] / s).toFixed(2))
      .join(" "),
  );
}
