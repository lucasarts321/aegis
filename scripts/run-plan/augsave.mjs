import fs from "node:fs";
import {
  tb,
  solve,
  test,
  pred,
  R,
  n,
  g0,
  na,
  no,
  al,
  kind,
  fit,
  op,
  nab,
} from "./augfit.mjs";
const SD = (process.env.SD ?? "2,1.5,1.5,2,0,2,1").split(",").map(Number);
const late = process.argv.includes("late");
const F = (f) => {
  const b = fs.readFileSync(f);
  return new Float64Array(b.buffer, b.byteOffset, b.length / 8);
};
const tell = (w, name, f) => {
  const l = pred(w, -1);
  let a = 0,
    b = 0,
    c = 0,
    d = 0;
  for (let j = 0; j < n; j++)
    if (f(j)) {
      a += l[j] * R.y[j];
      b += l[j] ** 2;
      c += (l[j] * R.y[j]) ** 2;
      d += l[j] * R.pv[j];
    }
  console.log(
    name,
    "slope",
    (a / b).toFixed(2),
    "±",
    ((1.96 * Math.sqrt(c * 1.1)) / b).toFixed(2),
    "placebo",
    (d / b).toFixed(2),
  );
};
// take rate of each augment, for the level that goes with it
const tq = new Float64Array(na),
  tc = new Float64Array(na);
for (let j = 0; j < n; j++) {
  tq[R.a[j]] += R.q[j];
  tc[R.a[j]]++;
}
if (!late)
  fs.writeFileSync(
    "data/augtake.txt",
    [...tq].map((x, i) => (tc[i] ? tb(x / tc[i]) : 3)).join(" "),
  );
if (process.argv.includes("S")) {
  if (!late) throw Error("late");
  tell(
    F("data/augc.f64"),
    "newest days, other difficulties (S)",
    (j) => R.five[j] === 0,
  );
} else if (late) {
  tell(
    F("data/augc.f64"),
    "days after 1217, difficulty 5 (C)",
    (j) => R.five[j] === 1,
  );
} else {
  const all = [solve(SD, 0), solve(SD, 1), solve(SD, -1)];
  ["_a", "_b", ""].forEach((h, i) =>
    fs.writeFileSync("data/augc" + h + ".f64", Buffer.from(all[i].buffer)),
  );
  const h = R.h.slice();
  for (const [f, t] of [
    [1, 0],
    [0, 1],
  ]) {
    for (let j = 0; j < n; j++) R.h[j] = R.five[j] === f ? 0 : 1;
    const w = solve(SD, 0);
    tell(
      w,
      "fitted on " + "BA"[f] + ", tested on " + "BA"[t],
      (j) => R.five[j] === t,
    );
  }
  R.h.set(h);
  const w = all[2];
  const f = (a, b) => [...w.slice(a, b)].map((x) => x.toFixed(2)).join(" ");
  console.log(
    "level by rarity",
    f(0, 4),
    "| AI fit bins",
    f(g0[3], g0[4]),
    "| fed",
    f(g0[5], g0[6]),
  );
  const top = new Map();
  for (let j = 0; j < n; j++) {
    const c = kind[R.a[j]] * no + R.o[j];
    top.set(c, (top.get(c) ?? 0) + 1);
  }
  const ab = fs.readFileSync("data/abilities.txt", "utf8").trim().split("\n");
  const { nm } = await import("./lib.mjs");
  const cs = [...top]
    .filter((x) => x[1] > 1000)
    .map(([c]) => [
      w[g0[2] + c] + w[g0[3] + fit[c]],
      ab[(c / no) | 0] + " + " + nm(op[c % no]),
    ])
    .sort((a, b) => b[0] - a[0]);
  const s = (x) => x.map((y) => y[1] + " " + y[0].toFixed(1)).join(", ");
  console.log("best", s(cs.slice(0, 25)), "\nworst", s(cs.slice(-15)));
  const as = al
    .map((a, i) => [w[g0[1] + i], a[1]])
    .filter((x) => x[0])
    .sort((a, b) => b[0] - a[0]);
  console.log("augments", s(as.slice(0, 22)), "\n...", s(as.slice(-15)));
  for (const q of ["hoodwink", "spirit_breaker", "dawnbreaker"])
    console.log(q, s(as.filter((x) => x[1].startsWith(q))));
}
