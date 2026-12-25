// What each antique is worth to each hero at equal wealth, in win points, from
// public Puppet King games: the same hero, net worth, account upgrades and
// deaths after shop 12, with the antique in an active slot or not. An
// association, not proof. Nothing that identifies a match or player is kept.
//   node scripts/antiques.mjs <folder with *.jsonl.gz> <src/antique-lift.json>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { antiques } from "./antique-list.mjs";

const [dir, outPath] = process.argv.slice(2);
if (!dir || !outPath) throw Error("Pass the batch folder and the output file.");
const SHOP = 12,
  // A hero's own number counts in full only with many runs. 500 predicted 40%
  // of the games best from the other 60%.
  SHRINK = 500,
  RUNS = 150;
const known = new Set(antiques);
const catalog = JSON.parse(
  fs.readFileSync(
    new URL("../reference/midway/catalog.json", import.meta.url),
    "utf8",
  ),
);
const names = new Map(
  catalog.filter((e) => e.kind === "hero").map((e) => [e.key, e.name]),
);
const seen = new Set();
const heroes = new Map();
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".gz"))) {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, file)), {
    maxOutputLength: 2 ** 32,
  });
  for (let at = 0; at < raw.length;) {
    let end = raw.indexOf(10, at);
    if (end < 0) end = raw.length;
    const line = raw.toString("utf8", at, end);
    at = end + 1;
    let game;
    try {
      game = JSON.parse(line);
    } catch {
      continue;
    }
    if (game.difficulty !== 5 || seen.has(game.match_id)) continue;
    seen.add(game.match_id);
    for (const p of game.players) {
      const r = p.rounds?.[SHOP];
      if (!r) continue;
      const hero = p.hero.replace("npc_dota_hero_", "");
      if (!heroes.has(hero)) heroes.set(hero, []);
      heroes.get(hero).push({
        win: Number(game.winner === 2),
        worth: r.net_worth,
        deaths: Math.min(4, r.deaths),
        upgrades: Object.values(p.upgrades ?? {}).reduce(
          (n, v) => n + Math.sqrt(v),
          0,
        ),
        has: [
          ...new Set(
            (r.items ?? [])
              .filter((i) => i.slot < 6)
              .map((i) =>
                (i.item ?? "").replace(/^item_(?:dark_carnival_)?/, ""),
              )
              .filter((k) => known.has(k)),
          ),
        ],
      });
    }
  }
}
const all = {},
  own = {};
for (const [hero, rows] of heroes) {
  const cut = (of, parts) => {
    const sorted = rows.map(of).sort((a, b) => a - b);
    const marks = [];
    for (let i = 1; i < parts; i++)
      marks.push(sorted[Math.floor((sorted.length * i) / parts)]);
    return (x) => marks.filter((v) => of(x) > v).length;
  };
  const worth = cut((x) => x.worth, 10),
    upgrades = cut((x) => x.upgrades, 4);
  const groups = {};
  for (const x of rows)
    (groups[[worth(x), upgrades(x), x.deaths].join()] ??= []).push(x);
  for (const g of Object.values(groups)) {
    if (g.length < 25) continue;
    const mean = g.reduce((n, x) => n + x.win, 0) / g.length;
    for (const x of g)
      for (const key of x.has)
        for (const t of [
          (all[key] ??= [0, 0]),
          ((own[hero] ??= {})[key] ??= [0, 0]),
        ]) {
          t[0] += x.win - mean;
          t[1]++;
        }
  }
}
const out = {};
for (const hero of [...heroes.keys()].sort()) {
  const name = names.get(hero);
  if (!name) throw Error("Unknown hero " + hero);
  const list = Object.entries(own[hero] ?? {})
    .filter(([, t]) => t[1] >= RUNS)
    .map(([key, [sum, runs]]) => {
      const [total, n] = all[key];
      const points = (sum + (total / n) * SHRINK) / (runs + SHRINK);
      return [key, Math.round(points * 1000) / 10];
    })
    .sort((a, b) => b[1] - a[1]);
  out[name] = Object.fromEntries(list);
}
fs.writeFileSync(outPath, JSON.stringify(out, null, 1) + "\n");
console.log(seen.size + " games, " + Object.keys(out).length + " heroes");
