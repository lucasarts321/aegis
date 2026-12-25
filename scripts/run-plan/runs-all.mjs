// Whole archived runs, shop by shop, with the cards, loose parts, augments and income those players really had.
// Each buyer keeps its own gold, gear and augments. Values that decide come from one half of the games, values that judge from the other.
//   node runs-all.mjs <games> <buyers> [late] [json]
import fs from "node:fs";
import path from "node:path";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData as W,
} from "node:worker_threads";
import { L, load, nm, rev } from "./lib.mjs";
const [G = "1000", WHAT = "old,cur,new", ARG = "{}"] = process.argv.slice(2);
const arg = JSON.parse(ARG);
// AEGIS_OLD names a checkout of the version to compare with.
const WT = path.resolve(import.meta.dirname, "../..");
const OLD = process.env.AEGIS_OLD ?? WT;
const SRCS = {
  old: [OLD, null],
  cur: [OLD, OLD + "/src/run-model"],
  new: [WT, "data/run-model"],
  ...(arg.srcs ?? {}),
};
if (isMainThread) {
  const D = load("d5");
  const T = arg.T ?? 22;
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
  const names = Object.keys(all[0].s),
    mean = (f) => all.reduce((a, x) => a + f(x), 0) / all.length,
    se = (f) => {
      const m = mean(f);
      return (
        1.96 *
        Math.sqrt(
          all.reduce((a, x) => a + (f(x) - m) ** 2, 0) /
            all.length /
            all.length,
        )
      );
    };
  console.log(all.length, "runs", ((Date.now() - t0) / 1000).toFixed(0) + "s");
  for (const n of names) {
    const q = (f) => mean((x) => f(x.s[n]));
    const d = (f) =>
      mean((x) => f(x.s[n]) - f(x.s[names[0]])).toFixed(2) +
      " ±" +
      se((x) => f(x.s[n]) - f(x.s[names[0]])).toFixed(2);
    console.log(
      n.padEnd(7),
      "total",
      q((s) => s.v + s.a).toFixed(2),
      "| vs first",
      d((s) => s.v + s.a),
      "| items",
      d((s) => s.v),
      "| augments",
      d((s) => s.a),
      "| left x1",
      d((s) => s.v + s.a - s.left / 1000),
      "| early/mid/late",
      [0, 1, 2].map((i) => d((s) => s.st[i])).join(" , "),
      "| cards",
      q((s) => s.n).toFixed(1),
      "parts",
      q((s) => s.parts).toFixed(1),
      "augs",
      q((s) => s.na).toFixed(1),
      "spent",
      q((s) => s.spent).toFixed(0),
      "left",
      q((s) => s.left).toFixed(0),
      "ms",
      q((s) => s.ms / s.shops).toFixed(0),
    );
  }
  fs.writeFileSync("data/runs-last.json", JSON.stringify(all));
} else {
  const D = new Int16Array(W.b),
    V = new Float32Array(W.v);
  const P = D.length / L.N;
  const { runPlanner, shopRounds, dice } = await import(
    "file:///" + WT + "/src/run-plan.ts"
  );
  const J = ["_a", "_b"].map((h) => {
    const m = JSON.parse(
      fs.readFileSync((arg.judge ?? "data/run-model") + h + ".json"),
    );
    const r = runPlanner(m);
    const F = Int8Array.from(Buffer.from(m.fits, "base64"));
    const oi = new Map(m.openers.map((k, i) => [k, i]));
    r.aug = (key, rar, op, held) => {
      const a = m.augments[key];
      if (!a) return 0;
      const o = oi.get(op);
      return (
        (arg.shift ?? 0) +
        a[1] +
        (o === undefined ? 0 : F[a[0] * m.openers.length + o] / 20) +
        m.again[Math.min(2, held)][rar]
      );
    };
    r.op = (k) => oi.get(k) ?? -1;
    return r;
  });
  const nc = J[0].nc;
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
  const names = J[0].model.items.map((x) => x[0]);
  const book = JSON.parse(fs.readFileSync(WT + "/public/intelligence.json"));
  const label = new Map(
    book.cohorts.flatMap((g) =>
      g.rolls.filter((r) => r.kind === "ability").map((r) => [r.key, r.label]),
    ),
  );
  const ab = fs.readFileSync("data/abilities.txt", "utf8").trim().split("\n");
  const num = ["+10", "+15", "+20", "+30"];
  const lower =
    /^(cooldown|mana cost|cast point|ability charge restore time|speed penalty when active)$/i;
  const AUG = new Map(
    fs
      .readFileSync("data/augs.txt", "utf8")
      .trim()
      .split("\n")
      .map((l) => l.split(" "))
      .filter((f) => +f[2] >= 6 && label.has(f[1]) && J[0].model.augments[f[1]])
      .map((f) => [
        +f[0],
        { key: f[1], ab: ab[+f[2]], label: label.get(f[1]) },
      ]),
  );
  const alone = [495, 990, 1584, 2400];
  const { fullRecipes: FR } = await import("file:///" + WT + "/src/recipes.ts");
  const PC = JSON.parse(fs.readFileSync(WT + "/src/part-costs.json"));
  const { loadCatalog } = await import(
    "file:///" + WT + "/scripts/plans/catalog.mjs"
  );
  const catalog = loadCatalog();
  const by = new Map(),
    abil = new Map();
  for (const e of catalog) {
    if (
      (e.kind === "item" || e.kind === "souvenir") &&
      (!by.has(e.key) || e.collection === "midway")
    )
      by.set(e.key, e);
    if (
      e.kind === "ability" &&
      (!abil.has(e.hero + e.name) || e.collection === "midway")
    )
      abil.set(e.hero + e.name, e);
  }
  const heroes = new Map(
      catalog.filter((e) => e.kind === "hero").map((e) => [e.key, e.name]),
    ),
    H = rev("hero"),
    eid = (e) => [e.collection, e.kind, e.key].join("/"),
    ent = (x) => {
      const k = nm(idOf[x]);
      return by.get(k) ?? by.get(k.replace("~", "dark_carnival_"));
    };
  const buyers = {};
  for (const n of WHAT.split(",")) {
    const [S, mf] = SRCS[n];
    const use =
      mf && (await import("file:///" + S + "/src/run-plan.ts")).useRunModel;
    const raw =
      mf &&
      ["_a", "_b"].map((h) => JSON.parse(fs.readFileSync(mf + h + ".json")));
    const { plan } = await import("file:///" + S + "/src/shop.ts");
    let cur = -1;
    buyers[n] = (p, s, cards, m, aug) => {
      if (use && cur !== m) {
        cur = m;
        use(raw[m]);
      }
      const o = p * L.N;
      const own = s.owned.map(ent).filter(Boolean);
      const op = by.get(nm(D[o + 7]).replace("~", "dark_carnival_"));
      const offers = [],
        back = new Map();
      const hero = heroes.get(H[D[o]]);
      for (const x of cards) {
        const e = ent(x);
        if (!e) continue;
        offers.push({ entry: e, cost: J[0].price(x, s.owned) });
        back.set(e, x);
      }
      const have = new Set(own.map((e) => e.key));
      for (const { entry: e } of [...offers])
        for (const k of FR[e.key]?.[0] ?? []) {
          if (offers.length >= 15) break;
          if (
            have.has(k) ||
            FR[k]?.length ||
            offers.some((q) => q.entry.key === k)
          )
            continue;
          const c = by.get(k),
            i = names.indexOf(k);
          if (c && PC[k] && i >= 0) {
            offers.push({ entry: c, cost: PC[k], parent: e.name });
            back.set(c, i);
          }
        }
      let ae;
      if (aug) {
        const [t, f] = aug.label.split(" · ");
        ae = abil.get(hero + t);
        if (ae && f) {
          offers.push({
            entry: ae,
            cost: alone[aug.rar],
            effect: f
              .split(" / ")
              .map(
                (x) =>
                  x +
                  " " +
                  (lower.test(x.trim()) ? "-" : "+") +
                  num[aug.rar].slice(1) +
                  (/cost|cooldown|chance|pct/i.test(x) ? "%" : ""),
              )
              .join(" / "),
          });
          back.set(ae, "aug");
        }
      }
      const pos = {};
      own.forEach((e, i) => (pos[i] = eid(e)));
      let used = s.augs.length;
      const inv = own.slice(0, 6).map((e, i) => {
        const oc = Math.min(2, used);
        used -= oc;
        return {
          host: eid(e),
          slot: i,
          name: e.name,
          colors: ["empty", "empty"],
          occupied: oc,
          empty: 2 - oc,
          bindings: [],
          redRims: [],
        };
      });
      const full = inv.filter((x) => !x.empty).map((x) => x.host);
      const r = s.round,
        z = o + L.oR + r * L.ROUND;
      const q = plan({
        builds: [],
        book,
        catalog,
        hero,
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
          ...(full.length ? { fullSockets: full } : {}),
        },
        stats: { level: D[z] },
        positions: pos,
        augments: s.augs.map((a) => a.text),
        owned: op ? [...own, op] : own,
        round: "shop",
        offers,
      });
      const got = [];
      for (const x of q.picks) {
        const c = back.get(x.entry);
        if (c !== undefined) got.push(c);
      }
      const pn = q.route?.pin;
      const pin = cards.find(
        (x) => ent(x)?.name === (pn?.parent ?? pn?.name) && !got.includes(x),
      );
      return {
        got,
        pin: pin ?? -1,
        pinAug:
          !!ae && !got.includes("aug") && pn?.name === ae.name && !pn.parent,
      };
    };
  }
  const rows = [];
  let err;
  const R = dice((arg.seed ?? 77) + W.i);
  let tries = 0;
  const want = Math.ceil(+G / W.T);
  while (rows.length < want && tries++ < want * 60) {
    const p = Math.floor(R() * P),
      o = p * L.N;
    if (arg.late ? !(D[o + 3] > 1217) : D[o + 3] > 1217) continue;
    if (arg.five !== false && D[o + 5] !== 5) continue;
    const hf = (D[(p - (p % 4)) * L.N + 4] >> 1) & 1,
      judge = J[1 - hf];
    const opk = nm(D[o + 7]).replace("~", "dark_carnival_"),
      jop = judge.op(opk);
    const run = [];
    const pc = (x) => J[0].cost[x];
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
      for (let i = 0; i < 14; i++) {
        const x = byId.get(D[b + 3 + i]);
        if (x < nc && !cards.includes(x)) cards.push(x);
      }
      let aug,
        paid = 0;
      for (let i = 0; i < Math.min(6, D[b + 28]); i++) {
        const a = AUG.get(D[b + 29 + 3 * i]);
        const rar = Math.max(0, Math.min(3, D[b + 30 + 3 * i] - 1));
        if (D[b + 31 + 3 * i] > 0) paid += alone[rar];
        if (a && !aug) aug = { ...a, rar };
      }
      const items =
        gear(r).reduce((a, x) => a + pc(x), 0) -
        gear(r - 1).reduce((a, x) => a + pc(x), 0);
      const other = Math.max(
        0,
        D[z + 2] * 4 + inc - D[now + 2] * 4 - Math.max(0, items) - paid,
      );
      run.push({
        r,
        inc: Math.max(0, inc - other),
        cards,
        aug,
        v: V[p * 16 + r],
      });
    }
    if (run.length < 6) continue;
    try {
      const out = {};
      for (const what of WHAT.split(",")) {
        const s = {
          round: 0,
          gold: Math.max(0, D[o + L.oR + 2] * 4),
          owned: gear(0),
          augs: [],
        };
        let pin = -1,
          keep = null,
          v = 0,
          a = 0,
          n = 0,
          na = 0,
          parts = 0,
          spent = 0,
          ms = 0;
        const st = [0, 0, 0];
        run.forEach((x, i) => {
          s.round = x.r;
          s.gold += x.inc;
          const cards = [...x.cards];
          if (pin >= 0 && !cards.includes(pin)) cards.push(pin);
          const aug = keep ?? x.aug;
          const t = performance.now();
          const q = buyers[what](p, s, cards, hf, aug);
          ms += performance.now() - t;
          const k = Math.max(0.05, 4 * x.v * (1 - x.v)) || 1,
            open = s.gold,
            f = x.r < 5 ? 0 : x.r < 9 ? 1 : 2;
          for (const c of q.got) {
            if (c === "aug") {
              const cost = alone[aug.rar];
              if (cost > s.gold) continue;
              const held = s.augs.filter((y) => y.ab === aug.ab).length;
              const w = k * judge.aug(aug.key, aug.rar, opk, held);
              a += w;
              st[f] += w;
              s.gold -= cost;
              spent += cost;
              s.augs.push({
                ab: aug.ab,
                text:
                  aug.label.split(" · ")[0] +
                  " · " +
                  aug.label
                    .split(" · ")[1]
                    .split(" / ")
                    .map(
                      (y) =>
                        y +
                        " " +
                        (lower.test(y.trim()) ? "-" : "+") +
                        num[aug.rar].slice(1),
                    )
                    .join(" / "),
              });
              na++;
              continue;
            }
            const cost = J[0].price(c, s.owned);
            if (cost > s.gold) continue;
            if (c < nc) {
              const w =
                k *
                judge.worth(
                  D[o],
                  x.r,
                  open,
                  s.owned.filter((y) => y < nc),
                  c,
                  jop,
                );
              v += w;
              st[f] += w;
              n++;
            } else parts++;
            s.gold -= cost;
            spent += cost;
            s.owned = J[0].buy(s.owned, c);
          }
          pin = i + 1 < run.length ? q.pin : -1;
          keep = q.pinAug ? aug : null;
        });
        out[what] = {
          v,
          a,
          st,
          n,
          na,
          parts,
          spent,
          left: s.gold,
          ms,
          shops: run.length,
        };
      }
      rows.push({ p, hf, s: out });
    } catch (e) {
      err ??= e.stack.slice(0, 900);
      if (tries > want * 3) break;
    }
  }
  parentPort.postMessage({ rows, err });
}
