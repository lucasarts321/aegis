// Play whole archived runs shop by shop with the cards and income those players really had. Each buyer keeps its own gold and gear.
// Values that decide come from one half of the games, values that judge from the other half.
//   node runs.mjs <games> <what> [min day]
import fs from "node:fs";
import path from "node:path";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData as W,
} from "node:worker_threads";
import { L, load, nm, rev } from "./lib.mjs";
const [G = "2000", WHAT = "greedy,look", MIN = "0", ARG = "{}"] =
  process.argv.slice(2);
// AEGIS_OLD names a checkout of the version to compare with.
const SRC = path.resolve(import.meta.dirname, "../../src");
const OLD = process.env.AEGIS_OLD;
if (isMainThread) {
  const D = load("d5");
  const T = 22;
  const b = fs.readFileSync("data/vpre.f32");
  const sv = new SharedArrayBuffer(b.length);
  new Uint8Array(sv).set(b);
  const t0 = Date.now();
  const all = [];
  await Promise.all(
    Array.from(
      { length: T },
      (_, i) =>
        new Promise((ok) => {
          const w = new Worker(new URL(import.meta.url), {
            workerData: { b: D.buffer, v: sv, i, T },
            argv: process.argv.slice(2),
          });
          w.on("message", (m) => {
            all.push(...m.rows);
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
  const names = Object.keys(all[0].s);
  const k = names.length;
  const mean = (f) => all.reduce((a, x) => a + f(x), 0) / all.length;
  const se = (f) => {
    const m = mean(f);
    return (
      1.96 *
      Math.sqrt(
        all.reduce((a, x) => a + (f(x) - m) ** 2, 0) / all.length / all.length,
      )
    );
  };
  console.log(
    all.length,
    "runs",
    ((Date.now() - t0) / 1000).toFixed(0) +
      "s   win points per run (unspent gold at the end costs 1 per 1,000)",
  );
  for (const n of names) {
    const q = (f) => mean((x) => f(x.s[n]));
    console.log(
      n.padEnd(12),
      q((s) => s.v).toFixed(2),
      "±" + se((x) => x.s[n].v).toFixed(2),
      " minus first",
      mean((x) => x.s[n].v - x.s[names[0]].v).toFixed(2),
      "±" + se((x) => x.s[n].v - x.s[names[0]].v).toFixed(2),
      " early/mid/late",
      [0, 1, 2].map((i) => q((s) => s.st[i]).toFixed(2)).join(" "),
      " cards",
      q((s) => s.n).toFixed(1),
      " spent",
      q((s) => s.spent).toFixed(0),
      " left at end",
      q((s) => s.left).toFixed(0),
      " carried mid run",
      q((s) => s.carry).toFixed(0),
      " own scoring",
      q((s) => s.own).toFixed(2),
      " ms",
      q((s) => s.ms / Math.max(1, s.shops)).toFixed(1),
    );
  }
  if (JSON.parse(ARG).save) {
    // mean feature vector of what each buyer bought, by half
    for (const [kk, file] of [
      ["fe", "data/mix-all.txt"],
      ["fz", "data/mix-early.txt"],
    ]) {
      const o = [];
      for (const n of names)
        for (const h of [0, 1]) {
          const a = all.filter((x) => x.hf === h);
          const f = {};
          let L = 0;
          for (const x of a) {
            L += x.s[n].left;
            for (const j in x.s[n][kk])
              f[j] = (f[j] ?? 0) + x.s[n][kk][j] / a.length;
          }
          o.push(
            [
              n,
              h,
              L / a.length,
              Object.entries(f)
                .map((e) => e[0] + ":" + e[1].toPrecision(6))
                .join(","),
            ].join(" "),
          );
        }
      fs.writeFileSync(file, o.join("\n"));
    }
  }
} else {
  const D = new Int16Array(W.b),
    V = new Float32Array(W.v);
  const P = D.length / L.N;
  const M = await import("file:///" + SRC + "/run-plan.ts");
  const { runPlanner, shopRounds, dice } = M;
  const arg = JSON.parse(ARG);
  const half = ["_a", "_b"].map((h) =>
    runPlanner(JSON.parse(fs.readFileSync("data/run-model" + h + ".json"))),
  );
  const nc = half[0].nc;
  const byId = new Map(),
    idOf = [];
  fs.readFileSync("data/items.txt", "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .forEach((l, i) => {
      if (+l.split(" ")[0] > 0) byId.set(+l.split(" ")[0], i);
      idOf[i] = +l.split(" ")[0];
    });
  const names = half[0].model.items.map((x) => x[0]);
  const olds = {};
  for (const [nm0, SR] of [
    ...(OLD ? [["old", OLD + "/src"]] : []),
    ["new", SRC],
  ])
    if (1) {
      const SRC = SR;
      const swap =
        nm0 === "new"
          ? (await import("file:///" + SRC + "/run-plan.ts")).useRunModel
          : null;
      const raw = ["_a", "_b"].map((h) =>
        JSON.parse(fs.readFileSync("data/run-model" + h + ".json")),
      );
      let cur = -1;
      const { plan } = await import("file:///" + SRC + "/shop.ts");
      const { loadCatalog } = await import(
        "file:///" + SRC + "/../scripts/plans/catalog.mjs"
      );
      const catalog = loadCatalog();
      const book = JSON.parse(
        fs.readFileSync(SRC + "/../public/intelligence.json"),
      );
      const by = new Map();
      for (const e of catalog)
        if (e.kind === "item" || e.kind === "souvenir")
          if (!by.has(e.key) || e.collection === "midway") by.set(e.key, e);
      const heroes = new Map(
        catalog.filter((e) => e.kind === "hero").map((e) => [e.key, e.name]),
      );
      const H = rev("hero");
      const eid = (e) => [e.collection, e.kind, e.key].join("/");
      const ent = (x) => {
        const k = nm(idOf[x]);
        return by.get(k) ?? by.get(k.replace("~", "dark_carnival_"));
      };
      olds[nm0] = (p, s, cards, price, m) => {
        if (swap && cur !== m) {
          cur = m;
          swap(raw[m]);
        }
        const o = p * L.N;
        const own = s.owned.map(ent).filter(Boolean);
        const op = by.get(nm(D[o + 7]).replace("~", "dark_carnival_"));
        const offers = [];
        const back = new Map();
        for (const x of cards) {
          const e = ent(x);
          if (!e) continue;
          offers.push({ entry: e, cost: price(x, s.owned) });
          back.set(e, x);
        }
        const pos = {};
        own.forEach((e, i) => (pos[i] = eid(e)));
        const inv = own.slice(0, 6).map((e, i) => ({
          host: eid(e),
          slot: i,
          name: e.name,
          colors: ["empty", "empty"],
          occupied: 0,
          empty: 2,
          bindings: [],
          redRims: [],
        }));
        const r = s.round;
        const z = o + L.oR + r * L.ROUND;
        const q = plan({
          builds: [],
          book,
          catalog,
          hero: heroes.get(H[D[o]]),
          inventory: inv,
          goldKnown: true,
          gold: Math.round(s.gold),
          lives: Math.max(0, D[z - L.ROUND + 3]),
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
            opener: op && eid(op),
          },
          stats: { level: D[z] },
          positions: pos,
          augments: [],
          owned: op ? [...own, op] : own,
          round: "shop",
          offers,
        });
        const got = [];
        for (const x of q.picks) {
          const c = back.get(x.entry);
          if (c !== undefined) got.push(c);
        }
        const pin = cards.find(
          (x) =>
            ent(x)?.name === (q.route?.pin?.parent ?? q.route?.pin?.name) &&
            !got.includes(x),
        );
        return { got, pin: pin ?? -1 };
      };
    }
  const rows = [];
  let err;
  const R = dice(77 + W.i);
  let tries = 0;
  const want = Math.ceil(+G / W.T);
  while (rows.length < want && tries++ < want * 60) {
    const p = Math.floor(R() * P);
    const o = p * L.N;
    if (D[o + 3] <= +MIN || (+MIN === 0 && D[o + 3] > 1217)) continue;
    const h = D[o];
    const hf = (D[(p - (p % 4)) * L.N + 4] >> 1) & 1;
    const own = half[hf === 0 ? 0 : 1],
      judge = half[hf === 0 ? 1 : 0];
    // the shops of this run
    const run = [];
    const pc = (x) => half[0].cost[x];
    const gear = (r) => {
      const a = [];
      const z = o + L.oR + r * L.ROUND;
      for (let i = 0; i < 9; i++) {
        const x = byId.get(D[z + 6 + i]);
        if (x !== undefined) a.push(x);
      }
      return a;
    };
    for (const r of shopRounds) {
      const z = o + L.oR + (r - 1) * L.ROUND,
        now = z + L.ROUND,
        b = o + L.oS + r * L.SHOP;
      if (!D[z + 15] || !D[now + 15] || !D[b]) break;
      let inc = 0;
      const g = p - (p % 4);
      for (let q = g; q < g + 4; q++)
        if (q !== p) {
          const s = q * L.N + L.oR + r * L.ROUND;
          inc = Math.max(inc, (D[s + 1] - D[s - L.ROUND + 1]) * 4);
        }
      inc = Math.min(8000, inc);
      const cards = [];
      const bt = [];
      for (let i = 0; i < 14; i++) {
        const x = byId.get(D[b + 3 + i]);
        if (x < nc && !cards.includes(x)) {
          cards.push(x);
          if ((D[b + 17] >> i) & 1) bt.push(x);
        }
      }
      const items =
        gear(r).reduce((a, x) => a + pc(x), 0) -
        gear(r - 1).reduce((a, x) => a + pc(x), 0);
      const other = Math.max(
        0,
        D[z + 2] * 4 + inc - D[now + 2] * 4 - Math.max(0, items),
      );
      run.push({
        r,
        inc: Math.max(0, inc - other),
        cards,
        bt,
        v: V[p * 16 + r],
      });
    }
    if (run.length < +(arg.min ?? 6)) continue;
    try {
      const out = {};
      const lucky = dice(p);
      const luckSets = Array.from({ length: arg.n ?? 24 }, () => ({
        l: Array.from({ length: 11 }, () => {
          const a = Float64Array.from(
            { length: nc + 1 },
            () => -Math.log(lucky()),
          );
          a[nc] = lucky();
          return a;
        }),
        s: Array.from(
          { length: 11 },
          () => (lucky() + lucky() + lucky() - 1.5) * 2,
        ),
      }));
      for (const what of WHAT.split(",")) {
        const s = {
          round: 0,
          gold: Math.max(0, D[o + L.oR + 2] * 4),
          owned: gear(0),
          last: new Int8Array(nc),
          took: new Uint8Array(nc),
          show: [],
        };
        let pin = -1,
          v = 0,
          cnt = 0,
          spent = 0,
          carry = 0,
          ms = 0,
          ownv = 0;
        const st = [0, 0, 0],
          fe = {},
          fz = {};
        run.forEach((x, i) => {
          s.round = x.r;
          s.gold += x.inc;
          const cards = [...x.cards];
          if (pin >= 0 && !cards.includes(pin)) cards.push(pin);
          const t = performance.now();
          let got,
            np = -1;
          const nx = shopRounds[i + 1];
          if (what === "random") {
            got = [];
            let g = s.gold,
              ow = s.owned;
            for (const c of [...cards].sort(() => R() - 0.5))
              if (own.price(c, ow) <= g && ow.length < 6) {
                g -= own.price(c, ow);
                ow = own.buy(ow, c);
                got.push(c);
              }
          } else if (what === "player") {
            got = [];
            let g = s.gold,
              ow = s.owned;
            for (const c of [...x.bt].sort((a, b) => pc(b) - pc(a)))
              if (own.price(c, ow) <= g) {
                g -= own.price(c, ow);
                ow = own.buy(ow, c);
                got.push(c);
              }
          } else if (olds[what] || what === "mix") {
            const q = olds[what === "mix" ? (x.r < 5 ? "old" : "new") : what](
              p,
              s,
              cards,
              own.price,
              hf,
            );
            got = [];
            let g = s.gold,
              ow = s.owned;
            for (const c of q.got)
              if (own.price(c, ow) <= g) {
                g -= own.price(c, ow);
                ow = own.buy(ow, c);
                got.push(c);
              }
            np = q.pin;
          } else if (what.startsWith("greedy")) {
            got = own.choose(
              h,
              s,
              cards,
              x.r === 13
                ? -1
                : ((q) =>
                    q.length > 1 ? q[x.r < 5 ? 0 : x.r < 9 ? 1 : 2] : q[0])(
                    (what.slice(6) || "0").split("/").map(Number),
                  ),
            );
            if (nx) np = own.pinned(h, s, cards, got, nx);
          } else {
            const q = own.decide(h, s, cards, luckSets);
            got = q.got;
            np = q.pin;
          }
          ms += performance.now() - t;
          const k = Math.max(0.05, 4 * x.v * (1 - x.v)) || 1;
          const open = s.gold;
          let ow = s.owned;
          for (const c of got) {
            const z = k * judge.worth(h, x.r, open, ow, c);
            v += z;
            ownv += k * own.worth(h, x.r, open, ow, c);
            st[x.r < 5 ? 0 : x.r < 9 ? 1 : 2] += z;
            if (arg.save)
              own.feats(h, x.r, open, ow, c).forEach((j) => {
                fe[j] = (fe[j] ?? 0) + k;
                if (x.r < 5) fz[j] = (fz[j] ?? 0) + k;
              });
            spent += own.price(c, ow);
            ow = own.buy(ow, c);
            cnt++;
          }
          own.apply(h, s, cards, got);
          if (s.gold < -1) throw Error(what + " overspent " + s.gold);
          carry += s.gold / run.length;
          pin = nx ? np : -1;
        });
        out[what] = {
          v: v - s.gold / 1000,
          own: ownv - s.gold / 1000,
          st,
          n: cnt,
          spent,
          left: s.gold,
          carry,
          ms,
          shops: run.length,
          fe: arg.save ? fe : undefined,
          fz,
        };
      }
      rows.push({ p, hf, s: out });
    } catch (e) {
      err ??= e.stack.slice(0, 600);
      if (tries > want * 3) break;
    }
  }
  parentPort.postMessage({ rows, err });
}
