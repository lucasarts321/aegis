// Aegis 1.14 plans archived shops. It sees what a player saw, with list prices and without augments on parts (not in the data).
//   node pol14.mjs <shops> <src folder> <out>
import fs from "node:fs";
import path from "node:path";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData as W,
} from "node:worker_threads";
import { L, load, nm, rev, ids } from "./lib.mjs";
const [
  N = "4000",
  SRC = path.resolve(import.meta.dirname, "../../src"),
  OUT = "data/pol14.json",
] = process.argv.slice(2);
if (isMainThread) {
  const D = load("d5");
  const T = 22;
  const out = [];
  const t0 = Date.now();
  const b = fs.readFileSync("data/vpre.f32");
  const sv = new SharedArrayBuffer(b.length);
  new Uint8Array(sv).set(b);
  await Promise.all(
    Array.from(
      { length: T },
      (_, i) =>
        new Promise((ok) => {
          const w = new Worker(new URL(import.meta.url), {
            workerData: { b: D.buffer, v: sv, i, T, n: Math.ceil(+N / T), SRC },
            argv: process.argv.slice(2),
          });
          w.on("message", (m) => {
            out.push(...m.rows);
            if (m.err) console.log(m.err);
          });
          w.on("error", (e) => {
            console.log(e);
            ok();
          });
          w.on("exit", ok);
        }),
    ),
  );
  fs.writeFileSync(OUT, JSON.stringify(out));
  fs.writeFileSync(
    OUT.replace(".json", ".txt"),
    out
      .map((x) =>
        [
          x.p,
          x.r,
          x.gold,
          x.cards
            .map((c, i) =>
              [
                c,
                x.score[i],
                x.min[i],
                x.pick.filter((q) => q[0] === c).reduce((a, q) => a + q[1], 0),
              ].join(":"),
            )
            .join(","),
        ].join(" "),
      )
      .join("\n"),
  );
  console.log(
    out.length,
    "shops",
    ((Date.now() - t0) / 1000).toFixed(0) + "s",
    "picked nothing",
    out.filter((x) => !x.pick.length).length,
    "mean cards bought",
    (out.reduce((a, x) => a + x.pick.length, 0) / out.length).toFixed(2),
  );
  console.log(JSON.stringify(out.slice(0, 3)));
} else {
  const D = new Int16Array(W.b),
    V = new Float32Array(W.v);
  const P = D.length / L.N;
  const S = "file:///" + W.SRC + "/";
  const { plan } = await import(S + "shop.ts");
  const { fullRecipes: F } = await import(S + "recipes.ts");
  const { loadCatalog } = await import(S + "../scripts/plans/catalog.mjs");
  const catalog = loadCatalog();
  const book = JSON.parse(
    fs.readFileSync(W.SRC + "/../public/intelligence.json"),
  );
  const labels = JSON.parse(
    fs.readFileSync(W.SRC + "/../scripts/puppet-labels.json"),
  ).labels;
  const cost = JSON.parse(fs.readFileSync(W.SRC + "/part-costs.json"));
  const by = new Map();
  for (const e of catalog)
    if (e.kind === "item" || e.kind === "souvenir")
      if (!by.has(e.key) || e.collection === "midway") by.set(e.key, e);
  const heroes = new Map(
    catalog.filter((e) => e.kind === "hero").map((e) => [e.key, e.name]),
  );
  const abil = catalog.filter((e) => e.kind === "ability");
  const life = catalog.find((e) => e.key === "dark_carnival_life_pickup");
  const eid = (e) => [e.collection, e.kind, e.key].join("/");
  const H = rev("hero");
  const leaves = (k, own) => {
    const i = own.indexOf(k);
    if (i >= 0) {
      own.splice(i, 1);
      return [];
    }
    const q = F[k];
    if (!q?.length) return [k];
    let best;
    for (const route of q) {
      const o = [...own];
      const l = route.flatMap((x) => leaves(x, o));
      if (
        !best ||
        l.reduce((a, x) => a + (cost[x] ?? 1000), 0) <
          best[0].reduce((a, x) => a + (cost[x] ?? 1000), 0)
      )
        best = [l, o];
    }
    own.splice(0, own.length, ...best[1]);
    return best[0];
  };
  let seed = W.i * 7919 + 13;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const rows = [];
  let err,
    tries = 0;
  while (rows.length < W.n && tries++ < W.n * 20) {
    const p = Math.floor(rnd() * P),
      r = 1 + Math.floor(rnd() * 13);
    const o = p * L.N,
      b = o + L.oS + r * L.SHOP;
    if (!D[b] || D[b + 1] !== 1 || D[b + 2] < 2 || D[o + 3] > 1217) continue;
    const z = o + L.oR + (r - 1) * L.ROUND,
      now = z + L.ROUND;
    if (!D[z + 15] || !(V[p * 16 + r] > 0)) continue;
    let inc = 0;
    const g0 = p - (p % 4);
    for (let q = g0; q < g0 + 4; q++)
      if (q !== p) {
        const s = q * L.N + L.oR + r * L.ROUND;
        inc = Math.max(inc, (D[s + 1] - D[s - L.ROUND + 1]) * 4);
      }
    const gold = Math.max(0, D[z + 2] * 4 + Math.min(8000, inc));
    const lives = Math.max(0, D[z + 3] - (D[now + 4] - D[z + 4]));
    const own = [],
      pos = {};
    for (let i = 0; i < 9; i++) {
      const k = nm(D[z + 6 + i]);
      const e = by.get(k) ?? by.get(k.replace("~", "dark_carnival_"));
      if (D[z + 6 + i] && e && !/fragile|activator/.test(k)) {
        own.push(e);
        pos[i] = eid(e);
      }
    }
    const op = by.get(nm(D[o + 7]).replace("~", "dark_carnival_"));
    if (!op) continue;
    const offers = [];
    const cards = [];
    const parts = new Map();
    const add = (id) => {
      const k = nm(id);
      const e = by.get(k);
      if (!e) return;
      const l = leaves(
        k,
        own.map((x) => x.key),
      );
      if (!l.length) return;
      const c = l.reduce((a, x) => a + (cost[x] ?? 1000), 0);
      cards.push(id);
      offers.push({ entry: e, cost: c });
      if (l.length > 1)
        for (const x of l) {
          const q = by.get(x);
          if (q && !parts.has(x))
            parts.set(x, [q, e.name, cost[x] ?? 1000, id]);
        }
    };
    for (let i = 0; i < 14; i++) if (D[b + 3 + i]) add(D[b + 3 + i]);
    for (let i = 0; i < 4; i++) if (D[b + 18 + i]) add(D[b + 18 + i]);
    for (const [x, [q, parent, c]] of parts)
      if (!offers.some((y) => eid(y.entry) === eid(q)))
        offers.push({ entry: q, parent, cost: c });
    let aug = null;
    if (D[b + 28] === 1) {
      const a = nm(D[b + 29]).replace("~affix_", ""),
        lv = D[b + 30];
      const lab = labels[a];
      if (lab && lab.includes(" · ")) {
        const [n, w] = lab.split(" · ");
        const e = abil.find(
          (x) => x.name === n && x.hero === heroes.get(H[D[o]]),
        );
        if (e && !offers.some((y) => eid(y.entry) === eid(e))) {
          aug = eid(e);
          offers.push({
            entry: e,
            effect: w
              .split(" / ")
              .map((t) => (/cooldown|mana/i.test(t) ? t + " -12%" : t + " +20"))
              .join(" / "),
            cost: [0, 495, 990, 1584, 2400][lv],
          });
        }
      }
    }
    offers.push({ entry: life, cost: 680, pinnable: false });
    if (offers.length > 16) {
      const extra = offers
        .filter((x) => x.parent)
        .sort((a, b) => b.cost - a.cost)
        .slice(0, offers.length - 16);
      for (const x of extra) offers.splice(offers.indexOf(x), 1);
    }
    if (offers.length > 16) continue;
    const inv = own
      .filter((e, i) => +Object.keys(pos)[i] < 6)
      .map((e, i) => ({
        host: eid(e),
        slot: +Object.keys(pos)[i],
        name: e.name,
        colors: ["empty", "empty"],
        occupied: 0,
        empty: 2,
        bindings: [],
        redRims: [],
      }));
    const input = {
      builds: [],
      book,
      catalog,
      hero: heroes.get(H[D[o]]),
      inventory: inv,
      goldKnown: true,
      gold,
      lives,
      livesKnown: true,
      context: {
        stage:
          r === 13
            ? "final"
            : r === 3 || r === 8
              ? "boss"
              : r === 12
                ? "approach"
                : "wave",
        opener: eid(op),
      },
      stats: { level: D[now] },
      positions: pos,
      augments: [],
      owned: [...own, op],
      round: "shop",
      offers: offers.slice(0, 24),
    };
    try {
      const q = plan(input);
      const map = (e) => {
        const x = q.ranked.find((y) => y === e) ?? e;
        if (x.parent) {
          const c = offers.find((y) => y.entry.name === x.parent);
          return c;
        }
        return x;
      };
      const sc = {};
      const idOf = (e) => {
        for (const c of cards) if (by.get(nm(c)) === e) return c;
      };
      for (const x of q.ranked) {
        if (x.entry.kind !== "item") continue;
        const id = x.parent
          ? idOf(
              [...by.values()].find(
                (y) =>
                  y.name === x.parent && cards.some((c) => by.get(nm(c)) === y),
              ),
            )
          : idOf(x.entry);
        if (id === undefined) continue;
        sc[id] = Math.max(sc[id] ?? -99, x.score);
      }
      const pick = [];
      for (const x of q.picks) {
        if (x.entry.key === life.key) {
          pick.push(["life", x.cost * (x.quantity ?? 1)]);
          continue;
        }
        if (aug && eid(x.entry) === aug) {
          pick.push(["aug", x.cost]);
          continue;
        }
        let id = x.parent
          ? idOf(
              [...by.values()].find(
                (y) =>
                  y.name === x.parent && cards.some((c) => by.get(nm(c)) === y),
              ),
            )
          : idOf(x.entry);
        if (id === undefined) id = parts.get(x.entry.key)?.[3];
        if (id !== undefined) pick.push([id, x.cost]);
      }
      rows.push({
        p,
        r,
        gold,
        cards,
        score: cards.map((c) => Math.round(sc[c] ?? 0)),
        min: cards.map((c) => {
          const l = leaves(
            nm(c),
            own.map((x) => x.key),
          );
          return Math.min(...l.map((x) => cost[x] ?? 1000));
        }),
        pick,
        aug: aug
          ? [
              D[b + 29],
              D[b + 30],
              Math.round(
                q.ranked.find((x) => eid(x.entry) === aug)?.score ?? 0,
              ),
            ]
          : null,
        pin: q.route?.pin?.parent ?? q.route?.pin?.name,
      });
    } catch (e) {
      err ??= e.stack.slice(0, 400);
    }
  }
  parentPort.postMessage({ rows, err });
}
