// Learns which stats matter for a hero, and how much is enough, from public
// Puppet King runs. Compares runs with the same level and gold, so a richer
// run doesn't count as proof. Writes src/stat-targets.json.
// Heroes not named keep their targets. All 31 at once need too much memory, so
// pass about eight at a time.
// Usage: node scripts/stats/targets.mjs <batches folder> "Hoodwink" ...
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { roleFor } from "../../src/context.ts";
import { magicFrom, sheet } from "../../src/stats.ts";

const [dir, ...heroes] = process.argv.slice(2);
if (!dir || !heroes.length) throw Error("Pass the batches folder and heroes.");
const catalog = JSON.parse(
  fs.readFileSync(
    new URL("../../reference/midway/catalog.json", import.meta.url),
    "utf8",
  ),
);
const keyOf = new Map(
  catalog
    .filter((e) => e.kind === "hero" && heroes.includes(e.name))
    .map((e) => ["npc_dota_hero_" + e.key, e.name]),
);
const runs = Object.fromEntries(heroes.map((h) => [h, []]));
const seen = new Set();
// One copy of each name, instead of millions.
const known = new Map();
const keyOfItem = (raw) => {
  let key = known.get(raw);
  if (!key) known.set(raw, (key = raw.replace("item_", "")));
  return key;
};
const skipped = [];
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".gz"))) {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, file)), {
    maxOutputLength: 2 ** 32,
  });
  for (let at = 0; at < raw.length;) {
    let end = raw.indexOf(10, at);
    if (end < 0) end = raw.length;
    const line = raw.toString("utf8", at, end);
    at = end + 1;
    if (![...keyOf.keys()].some((k) => line.includes(`"${k}"`))) continue;
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      skipped.push(file);
      continue;
    }
    if (r.difficulty !== 5 || seen.has(r.match_id)) continue;
    seen.add(r.match_id);
    for (const p of r.players) {
      const hero = keyOf.get(p.hero);
      if (!hero) continue;
      const rounds = Object.values(p.rounds ?? {})
        // Stats left in the purse say nothing about what to buy.
        .filter(
          (x) => x.level > 0 && x.items?.length && x.gold < 0.2 * x.net_worth,
        )
        .map((x) => ({
          level: x.level,
          gold: x.net_worth,
          items: x.items
            .filter((i) => i.slot < 6)
            .map((i) => keyOfItem(i.item)),
        }));
      if (rounds.length) runs[hero].push({ win: r.winner === 2, rounds });
    }
  }
}

const every = ["health", "armor", "magic", "damage", "speed"];
// What a front-liner and a damage dealer are there for.
const forRole = (hero) =>
  roleFor(hero) === "tank"
    ? ["health", "armor", "magic"]
    : ["health", "armor", "damage", "speed", "magic"];
// Account upgrades and intelligence put players a little above the sum.
const spare = 4;
const bands = [
  [1, 8],
  [9, 16],
  [17, 30],
];
const at = (list, share) => list[Math.floor((list.length - 1) * share)];
const pct = ([sum, n]) => (100 * sum) / n;
const file = new URL("../../src/stat-targets.json", import.meta.url);
const out = JSON.parse(fs.readFileSync(file, "utf8"));
for (const hero of heroes) {
  const all = runs[hero];
  const rows = [];
  all.forEach((run, id) =>
    run.rounds.forEach((x) =>
      rows.push({
        id,
        win: +run.win,
        level: x.level,
        gold: x.gold,
        ...sheet(hero, x.level, x.items),
        guard: magicFrom(x.items),
      }),
    ),
  );
  const target = { runs: all.length, low: {}, fine: {}, bands: [] };
  console.log(`\n${hero}: ${all.length} runs`);
  for (const [from, to] of bands) {
    // One moment per run, so a long run doesn't count several times.
    const mine = new Map();
    for (const r of rows)
      if (r.level >= from && r.level <= to) {
        const list = mine.get(r.id) ?? [];
        list.push(r);
        mine.set(r.id, list);
      }
    const groups = {};
    for (const [id, list] of mine)
      (groups[list[(id * 7919) % list.length].level] ??= []).push(
        list[(id * 7919) % list.length],
      );
    const peers = [];
    for (const g of Object.values(groups)) {
      const n = Math.min(6, Math.floor(g.length / 60));
      g.sort((a, b) => a.gold - b.gold);
      for (let i = 0; i < n; i++)
        peers.push(
          g.slice(
            Math.floor((g.length * i) / n),
            Math.floor((g.length * (i + 1)) / n),
          ),
        );
    }
    const matter = {};
    let idle = false;
    for (const stat of every) {
      const low = [0, 0],
        high = [0, 0],
        halves = [
          [0, 0],
          [0, 0],
        ];
      const tops = [
        [0, 0],
        [0, 0],
      ];
      for (const g of peers) {
        const mean = g.reduce((n, x) => n + x.win, 0) / g.length;
        const order = [...g].sort((a, b) => a[stat] - b[stat] || a.id - b.id);
        order.forEach((x, i) => {
          // Few carry any magic resistance, so that one is with or without.
          const share = stat === "magic" ? (x.guard ? 1 : 0) : i / order.length;
          const add = (t) => ((t[0] += x.win - mean), t[1]++);
          if (share < 0.3) {
            add(low);
            add(halves[x.id % 2]);
          } else if (share >= 0.7) {
            add(high);
            add(tops[x.id % 2]);
          }
        });
      }
      const gap = pct(high) - pct(low);
      // Most runs carry no resistance, so there the few that do must stand out.
      const steady =
        stat === "magic"
          ? halves.every((h, i) => pct(tops[i]) - pct(h) >= 1)
          : halves.every((h) => pct(h) <= -0.5);
      // About two standard errors for a difference between two such shares.
      const noise = 100 * Math.sqrt(0.25 / low[1] + 0.25 / high[1]) * 2;
      const counts =
        forRole(hero).includes(stat) && steady && gap >= Math.max(2, noise);
      if (counts) matter[stat] = Math.round(gap * 10) / 10;
      // Enough runs to say that resistance items hardly help, if at all.
      else if (stat === "magic") idle = gap <= 1 || gap + noise < 4;
      console.log(
        `  level ${from}-${to}`.padEnd(15),
        stat.padEnd(7),
        `low ${pct(low).toFixed(1)}`.padEnd(10),
        `high ${pct(high).toFixed(1)}`.padEnd(10),
        `halves ${halves.map((h) => pct(h).toFixed(1)).join(" ")}`.padEnd(18),
        `noise ${noise.toFixed(1)}`,
        counts ? "counts" : "",
      );
    }
    target.bands.push({ from, to, stats: matter, ...(idle ? { idle } : {}) });
  }
  for (const stat of every) {
    if (!target.bands.some((b) => b.stats[stat])) continue;
    const low = [],
      fine = [];
    for (let level = 1; level <= 27; level++) {
      const near = rows.filter((r) => Math.abs(r.level - level) <= 1);
      const sorted = near.map((r) => r[stat]).sort((a, b) => a - b);
      const won = near
        .filter((r) => r.win && (stat !== "magic" || r.guard))
        .map((r) => r[stat])
        .sort((a, b) => a - b);
      if (won.length < (stat === "magic" ? 60 : 200)) {
        // Too early for anyone to have it: nothing counts as low yet.
        if (fine.at(-1)) break;
        low.push(0);
        fine.push(0);
        continue;
      }
      low.push(
        Math.max(
          low.at(-1) ?? 0,
          at(sorted, 0.3) + (stat === "magic" ? spare : 0),
        ),
      );
      fine.push(
        Math.max(fine.at(-1) ?? 0, at(won, stat === "magic" ? 0.5 : 0.6)),
      );
    }
    target.low[stat] = low;
    target.fine[stat] = fine;
  }
  out[hero] = target;
}
if (skipped.length) console.log("Unreadable lines:", skipped.length);
fs.writeFileSync(
  file,
  JSON.stringify(
    Object.fromEntries(
      Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  ) + "\n",
);
