// How strong each hero is at the pick screen, and which heroes do well together.
// node scripts/draft-book.mjs .work/puppet-archive/batches src/draft-book.json
//
// A logistic model over public Puppet King games: one number per hero, one per
// pair on the same team, and the team's account upgrades. Without the upgrades,
// heroes that only long-time players have unlocked look better than they are.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";

/** Games that a pair term needs before it is believed. */
const doubt = 300;
const steps = 250;
const threads = 6;

if (!isMainThread) {
  const { dir, part } = workerData,
    games = [];
  for (const [i, name] of readdirSync(dir)
    .filter((n) => n.endsWith(".gz"))
    .sort()
    .entries()) {
    if (i % threads !== part) continue;
    const raw = gunzipSync(readFileSync(join(dir, name)), {
      maxOutputLength: 2 ** 32,
    });
    for (let at = 0; at < raw.length;) {
      let end = raw.indexOf(10, at);
      if (end < 0) end = raw.length;
      const line = raw.toString("utf8", at, end);
      at = end + 1;
      if (!line) continue;
      let r;
      try {
        r = JSON.parse(line);
      } catch {
        continue;
      }
      if (r.difficulty !== 5 || r.players?.length !== 4) continue;
      games.push([
        r.match_id,
        r.winner === 2 ? 1 : 0,
        r.players.map((p) => p.hero.replace("npc_dota_hero_", "")),
        r.players.reduce(
          (n, p) =>
            n +
            Math.sqrt(
              Object.values(p.upgrades ?? {}).reduce((a, b) => a + b, 0),
            ) /
              4,
          0,
        ),
      ]);
    }
  }
  parentPort.postMessage(games);
} else {
  const [dir, out] = process.argv.slice(2);
  if (!out) throw Error("Pass the folder of public games and the output file.");
  const names = new Map(
    JSON.parse(readFileSync("reference/midway/catalog.json", "utf8"))
      .filter((e) => e.kind === "hero")
      .map((e) => [e.key, e.name]),
  );
  const keys = [...names.keys()].sort(),
    n = keys.length,
    index = new Map(keys.map((k, i) => [k, i]));
  const parts = await Promise.all(
    Array.from(
      { length: threads },
      (_, part) =>
        new Promise((done, fail) =>
          new Worker(new URL(import.meta.url), { workerData: { dir, part } })
            .once("message", done)
            .once("error", fail),
        ),
    ),
  );
  const games = [...new Map(parts.flat().map((g) => [g[0], g])).values()]
    .filter((g) => g[2].every((k) => index.has(k)))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const middle = games.reduce((s, g) => s + g[3], 0) / games.length;

  // Features: heroes, then constant, upgrades and upgrades squared, then pairs.
  const pairs = new Map();
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) pairs.set(a * n + b, n + 3 + pairs.size);
  const size = n + 3 + pairs.size;
  const rows = games.map(([, won, team, upgrades]) => {
    const h = team.map((k) => index.get(k)).sort((a, b) => a - b),
      f = [...h, n];
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++)
        if (h[i] !== h[j]) f.push(pairs.get(h[i] * n + h[j]));
    return { won, f: Int32Array.from(f), u: (upgrades - middle) / 3 };
  });
  const weight = new Float64Array(size),
    mean = new Float64Array(size),
    square = new Float64Array(size);
  for (let t = 1; t <= steps; t++) {
    const slope = new Float64Array(size);
    for (const { won, f, u } of rows) {
      let z = weight[n + 1] * u + weight[n + 2] * u * u;
      for (const i of f) z += weight[i];
      const miss = 1 / (1 + Math.exp(-z)) - won;
      for (const i of f) slope[i] += miss;
      slope[n + 1] += miss * u;
      slope[n + 2] += miss * u * u;
    }
    const rate = 0.05 * (1 - t / steps) + 0.002;
    for (let i = 0; i < size; i++) {
      const pull = i < n ? 5 : i < n + 3 ? 0 : doubt,
        g = (slope[i] + pull * weight[i]) / rows.length;
      mean[i] = 0.9 * mean[i] + 0.1 * g;
      square[i] = 0.99 * square[i] + 0.01 * g * g;
      weight[i] -=
        (rate * mean[i]) /
        (1 - 0.9 ** t) /
        (Math.sqrt(square[i] / (1 - 0.99 ** t)) + 1e-7);
    }
  }

  const wins = rows.reduce((s, r) => s + r.won, 0),
    base = Math.log(wins / (rows.length - wins)),
    count = new Float64Array(n);
  for (const r of rows) for (const i of r.f.subarray(0, 4)) count[i]++;
  // A pair's number is on top of what the two heroes usually bring.
  const usual = new Float64Array(n),
    total = count.reduce((a, b) => a + b);
  const pair = (a, b) =>
    a === b ? 0 : weight[pairs.get(Math.min(a, b) * n + Math.max(a, b))];
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++) usual[a] += (pair(a, b) * count[b]) / total;
  const strength = keys.map((_, i) => weight[i] + 3 * usual[i]),
    average = strength.reduce((s, x, i) => s + x * count[i], 0) / total;
  const round = (x) => Math.round(x * 1000) / 1000;
  const book = {
    games: rows.length,
    base: round(base),
    heroes: Object.fromEntries(
      keys.map((k, i) => [names.get(k), round(strength[i] - average)]),
    ),
    pairs: {},
  };
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) {
      const v = round(pair(a, b) - usual[a] - usual[b]);
      if (Math.abs(v) >= 0.02)
        (book.pairs[names.get(keys[a])] ??= {})[names.get(keys[b])] = v;
    }
  writeFileSync(out, JSON.stringify(book) + "\n");
  console.log(
    rows.length + " games",
    Object.entries(book.heroes)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([h, x]) =>
          h + " " + (100 / (1 + Math.exp(-book.base - x))).toFixed(1) + "%",
      )
      .join(", "),
  );
}
