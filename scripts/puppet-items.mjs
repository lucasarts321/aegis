// Learn which finished items separate round 15 wins from round 15 losses for
// each hero, with the same model as puppet-learn.mjs. Final builds only: an
// association, not proof. The newest fifth of the matches only checks it.
//   node scripts/puppet-items.mjs <PuppetKing.sqlite3> <src/item-lift.json> [report.json]
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fullRecipes } from "../src/recipes.ts";

const [file, outPath, reportPath] = process.argv.slice(2);
const PASSES = 20,
  STEP = 0.35,
  // Shrinkage chosen on a random fifth of the older matches.
  HERO = 50,
  OPENER = 200,
  STACK = 1e4,
  ITEM = 1e6;
const db = new DatabaseSync(file, { readOnly: true });
db.exec("PRAGMA cache_size=-262144");
const each = (q) => {
  const s = db.prepare(q);
  s.setReturnArrays(true);
  return s.iterate();
};
const defs = new Map();
for (const [id, key, label, kind] of each(
  "SELECT id,key,label,kind FROM rolls",
))
  if (
    ["ability", "souvenir", "utility"].includes(kind) &&
    !/^(?:event_npc_|eldritch_)/.test(key) &&
    !/\blegacy\b/i.test(label)
  )
    defs.set(id, { key, kind });

// Everyone here reached the last round, so they had the same number of shops.
const matches = new Map(
  each("SELECT id,win FROM matches WHERE conflict=0 AND round=15"),
);
const ids = [...matches.keys()].sort((a, b) => a - b);
const cutoff = ids[Math.floor(ids.length * 0.8)];
const cells = new Map();
const rows = [];
// PID and GID follow the match id, so ordered scans can be merged directly.
const names = new Map(each("SELECT id,key FROM items"));
const parts = new Set(
  JSON.parse(fs.readFileSync("reference/midway/catalog.json", "utf8"))
    .filter((e) => e.kind === "item" && e.category === "Component")
    .map((e) => e.key),
);
// Plain Dota parts are not in the Midway catalog. They feed a recipe and have
// none of their own.
for (const paths of Object.values(fullRecipes))
  for (const key of paths.flat()) if (!fullRecipes[key]) parts.add(key);
const plain = (id) => names.get(id).replace(/^item_/, "");
const gear = each("SELECT gid,item FROM equipment ORDER BY gid");
const sockets = each(
  "SELECT gid,roll,level,eldritch FROM sockets ORDER BY gid",
);
let g = gear.next(),
  s = sockets.next();
for (const [pid, match, hero, opener, relics] of each(
  "SELECT pid,match_id,hero,opener,relics FROM players ORDER BY pid",
)) {
  const end = pid * 6 + 5;
  const use = opener !== null && matches.has(match);
  const held = new Set();
  let items = 0,
    loose = 0,
    count = 0,
    levels = 0,
    red = 0;
  const copies = new Map();
  for (; !g.done && g.value[0] <= end; g = gear.next()) {
    items++;
    held.add(g.value[1]);
    if (parts.has(plain(g.value[1]))) loose++;
  }
  for (; !s.done && s.value[0] <= end; s = sockets.next()) {
    if (!use) continue;
    const [, roll, level, eldritch] = s.value;
    count++;
    levels += level ?? 0;
    red += eldritch ? 1 : 0;
    if (defs.has(roll)) copies.set(roll, (copies.get(roll) ?? 0) + 1);
  }
  if (!use) continue;
  const name = hero + "\t" + opener;
  let cell = cells.get(name);
  if (!cell)
    cells.set(
      name,
      (cell = { id: cells.size, name, hero, opener, seen: new Map() }),
    );
  const features = [...copies.keys()];
  for (const [roll, n] of copies) if (n > 1) features.push(roll + STACK);
  for (const id of held) features.push(id + ITEM);
  for (const f of features) cell.seen.set(f, (cell.seen.get(f) ?? 0) + 1);
  rows.push({
    cell,
    match,
    win: matches.get(match),
    features,
    items,
    loose,
    count,
    levels,
    // Winners often simply had more. Compare builds with similar investment.
    x: [
      1,
      count / 10,
      levels / 20,
      red / 5,
      items / 6,
      loose / 6,
      JSON.parse(relics ?? "[]").length / 5,
    ],
  });
}
db.close();

const sigmoid = (x) => 1 / (1 + Math.exp(-x));
/** Logistic model with shrunken hero effects and smaller souvenir effects. */
function fit(data, withOpener = true) {
  const n = data.length;
  const eta = new Float64Array(n);
  const tables = [[new Map(), (r) => r.cell.hero, HERO]];
  if (withOpener) tables.push([new Map(), (r) => r.cell.name, OPENER]);
  // Integer slots are much faster than string lookups in the inner loops.
  const levels = tables.map(([table, group, prior]) => {
    const slot = new Map();
    const at = data.map((r) => {
      const name = group(r);
      let m = slot.get(name);
      if (!m) slot.set(name, (m = new Map()));
      return Int32Array.from(r.features, (f) => {
        if (!m.has(f)) (m.set(f, table.size), table.set(table.size, 0));
        return m.get(f);
      });
    });
    return { slot, at, prior, value: new Float64Array(table.size) };
  });
  const size = 7;
  for (let pass = 0; pass <= PASSES; pass++) {
    // Baseline: this hero and souvenir, plus how much gear the build has.
    const d = new Float64Array(cells.size),
      v = new Float64Array(cells.size);
    for (let i = 0; i < n; i++) {
      const p = sigmoid(eta[i]);
      d[data[i].cell.id] += data[i].win - p;
      v[data[i].cell.id] += p * (1 - p);
    }
    for (let i = 0; i < n; i++)
      eta[i] += d[data[i].cell.id] / (v[data[i].cell.id] + 2);
    const a = Array.from({ length: size }, () => new Float64Array(size + 1));
    for (let i = 0; i < n; i++) {
      const p = sigmoid(eta[i]),
        w = p * (1 - p),
        x = data[i].x;
      for (let j = 0; j < size; j++) {
        a[j][size] += (data[i].win - p) * x[j];
        for (let k = 0; k < size; k++) a[j][k] += w * x[j] * x[k];
      }
    }
    for (let i = 0; i < size; i++) {
      a[i][i] += 1e-3;
      for (let k = 0; k < size; k++) {
        if (k === i) continue;
        const f = a[k][i] / a[i][i];
        for (let j = i; j <= size; j++) a[k][j] -= f * a[i][j];
      }
    }
    const slope = a.map((row, i) => row[size] / row[i]);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < size; j++) eta[i] += slope[j] * data[i].x[j];
    if (pass === PASSES) break;
    for (const { at, prior, value } of levels) {
      const top = new Float64Array(value.length),
        bottom = new Float64Array(value.length);
      for (let i = 0; i < n; i++) {
        const p = sigmoid(eta[i]);
        for (const f of at[i]) {
          top[f] += data[i].win - p;
          bottom[f] += p * (1 - p);
        }
      }
      for (let f = 0; f < value.length; f++) {
        top[f] = (STEP * (top[f] - prior * value[f])) / (bottom[f] + prior);
        value[f] += top[f];
      }
      for (let i = 0; i < n; i++) for (const f of at[i]) eta[i] += top[f];
    }
  }
  return (cell, feature) =>
    levels.reduce((sum, { slot, value }, i) => {
      const f = slot.get(i ? cell.name : cell.hero)?.get(feature);
      return sum + (f === undefined ? 0 : value[f]);
    }, 0);
}

// Take one win and one loss with the same hero, first souvenir and similar
// gear. How often does the score prefer the win? 50% is a coin flip.
function strata(data) {
  const groups = new Map();
  for (const r of data) {
    const key = [
      r.cell.id,
      r.count >> 1,
      r.levels >> 2,
      r.items,
      r.loose,
    ].join();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].filter(
    (a) => a.some((r) => r.win) && a.some((r) => !r.win),
  );
}
function accuracy(groups, scores, weight) {
  let total = 0,
    all = 0;
  for (const group of groups) {
    let win = 0,
      loss = 0,
      good = 0;
    for (const a of group) {
      const w = weight ? (weight.get(a.match) ?? 0) : 1;
      if (!w) continue;
      if (!a.win) {
        loss += w;
        continue;
      }
      win += w;
      for (const b of group) {
        if (b.win) continue;
        const u = weight ? (weight.get(b.match) ?? 0) : 1;
        const x = scores.get(a) - scores.get(b);
        good += w * u * (x > 1e-9 ? 1 : x < -1e-9 ? 0 : 0.5);
      }
    }
    if (!win || !loss) continue;
    // Effective size, so one large group cannot decide the result.
    const size = (win * loss) / (win + loss);
    total += (size * good) / (win * loss);
    all += size;
  }
  return total / all;
}

const older = rows.filter((r) => r.match < cutoff);
const newer = rows.filter((r) => r.match >= cutoff);
const test = strata(newer);
const score = (value, only) =>
  new Map(
    test
      .flat()
      .map((r) => [
        r,
        r.features.reduce((n, f) => n + (only(f) ? value(r.cell, f) : 0), 0),
      ]),
  );
const isItem = (f) => f >= ITEM;
const finished = (f) => isItem(f) && !parts.has(plain(f - ITEM));
const learned = fit(older, false);
const result = {
  augments: score(learned, (f) => !isItem(f)),
  items: score(learned, finished),
  both: score(learned, (f) => !isItem(f) || finished(f)),
};
const accuracies = Object.fromEntries(
  Object.entries(result).map(([k, v]) => [k, accuracy(test, v)]),
);
let seed = 20261223;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pool = [...new Set(newer.map((r) => r.match))];
const alone = [],
  gains = [];
for (let i = 0; i < 100; i++) {
  const weight = new Map();
  for (let k = 0; k < pool.length; k++) {
    const m = pool[Math.floor(random() * pool.length)];
    weight.set(m, (weight.get(m) ?? 0) + 1);
  }
  const items = accuracy(test, result.items, weight);
  alone.push(items);
  gains.push(
    accuracy(test, result.both, weight) -
      accuracy(test, result.augments, weight),
  );
}
const range = (a) => {
  a.sort((x, y) => x - y);
  return [a[Math.floor(a.length * 0.025)], a[Math.floor(a.length * 0.975)]];
};
const report = {
  trainMatches: ids.length - pool.length,
  testMatches: pool.length,
  ...accuracies,
  itemsRange: range(alone),
  gain: range(gains),
};
report.passed = report.itemsRange[0] > 0.5 && report.gain[0] > 0;
console.log(report);
if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(report, null, 1));
if (!report.passed) process.exit(1);
// After the test, use every round 15 match for the shipped values.
const value = fit(rows, false);
const heroes = {};
for (const cell of cells.values()) {
  const h = (heroes[cell.hero] ??= { cell, seen: new Map() });
  for (const [f, n] of cell.seen)
    if (finished(f)) h.seen.set(f, (h.seen.get(f) ?? 0) + n);
}
const table = {};
for (const [hero, { cell, seen }] of Object.entries(heroes).sort())
  table[hero] = Object.fromEntries(
    [...seen]
      .filter(([, n]) => n >= 200)
      .map(([f]) => [plain(f - ITEM), Math.round(value(cell, f) * 1000) / 1000])
      .sort((a, b) => b[1] - a[1]),
  );
fs.writeFileSync(outPath, JSON.stringify(table, null, 1) + "\n");
