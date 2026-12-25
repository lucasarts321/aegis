// How winning players build each hero: which ability they commit to with each
// first souvenir, the augments and shop cards they take, and what they finish
// with. Reads the raw public match rows and keeps only totals.
//   node scripts/puppet-path.mjs <batches folder> <ids.json> <src/build-path.json> [last day]
// ids.json maps Dota's numbers to names, from its npc_ability_ids files. With a
// last day (20261218), later games are left out so they can be used as a test.
import {
  createReadStream,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { buildStep } from "../src/build-path.ts";
import { fullRecipes } from "../src/recipes.ts";

const [folder, idFile, out, last = "99999999"] = process.argv.slice(2);
const ids = JSON.parse(readFileSync(idFile, "utf8"));
const source = readFileSync("src-tauri/src/rewards/names.rs", "utf8");
const names = Object.fromEntries(
  [...source.matchAll(/"(npc_dota_hero_[a-z_]+)"\s*=>\s*"([^"]+)"/g)].map(
    (m) => [m[1], m[2]],
  ),
);
const catalog = JSON.parse(readFileSync("reference/midway/catalog.json"));
const openers = new Map(
  catalog.filter((e) => e.kind === "souvenir").map((e) => [e.key, e.name]),
);
const abilities = {};
for (const e of catalog)
  if (e.kind === "ability")
    (abilities[e.hero] ??= []).push([e.key.replace(/_dc$/, ""), e.name]);
for (const list of Object.values(abilities))
  list.sort((a, b) => b[0].length - a[0].length);

const affix = "item_dark_carnival_affix_";
const card = (n) => {
  const key = ids[n]?.replace(/^item_/, "");
  return key && !key.startsWith("dark_carnival_") && key !== "aghanims_shard"
    ? key
    : undefined;
};
const heroes = {},
  everyone = {},
  allRolls = {},
  seen = new Set();
const add = (row, taken) => {
  row[0]++;
  row[1] += taken;
};
const steps = () => [
  [0, 0],
  [0, 0],
  [0, 0],
];
let games = 0;
for (const file of readdirSync(folder)
  .filter((f) => f.endsWith(".gz"))
  .sort()) {
  if (file.slice(5, 13) > last) continue;
  const lines = createInterface({
    input: createReadStream(join(folder, file)).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (!line) continue;
    const game = JSON.parse(line);
    // Puppet King, and only the games that were won.
    if (game.difficulty !== 5 || game.winner !== 2) continue;
    if (game.players?.length !== 4 || seen.has(game.match_id)) continue;
    seen.add(game.match_id);
    games++;
    for (const p of game.players) {
      const name = names[p.hero];
      if (!name) continue;
      const hero = (heroes[name] ??= {
        runs: 0,
        cards: {},
        end: {},
        lean: {},
        builds: {},
      });
      const held = (r) =>
        (p.rounds?.[r]?.items ?? [])
          .filter((i) => i.slot < 6)
          .map((i) => i.item.replace("item_", ""));
      const skill = (roll) =>
        abilities[name]?.find(([key]) => roll?.startsWith(key))?.[1];
      // The ability with the most augments at the end is the build.
      const spent = {};
      for (const item of p.final?.items ?? [])
        for (const socket of item.slot < 6 ? (item.sockets ?? []) : []) {
          const s = skill(socket.augment?.replace(affix, ""));
          if (s) spent[s] = (spent[s] ?? 0) + 1;
        }
      const order = Object.entries(spent).sort((a, b) => b[1] - a[1]);
      const main =
        order.length && order[0][1] > (order[1]?.[1] ?? 0)
          ? order[0][0]
          : undefined;
      const build =
        main && (hero.builds[main] ??= { runs: 0, end: {}, rolls: {} });
      const door = (p.dialogs ?? []).filter(
        (d) => d.round === 0 && d.npc === "DoorPrize",
      );
      const opener =
        door.length === 1
          ? openers.get(door[0].picked?.item?.replace("item_", ""))
          : undefined;
      if (main)
        for (const key of ["", opener ?? ""].slice(0, opener ? 2 : 1)) {
          const row = (hero.lean[key] ??= {});
          row[main] = (row[main] ?? 0) + 1;
        }
      for (const shop of p.shop ?? []) {
        if (!p.rounds?.[shop.round - 1]) continue;
        const step = buildStep(held(shop.round - 1).length);
        const bought = new Set(shop.bought.map(card));
        for (const key of new Set(shop.offered.map(card)))
          if (key)
            for (const t of [hero.cards, everyone])
              add((t[key] ??= steps())[step], +bought.has(key));
        const taken = new Set((shop.scrolls_bought ?? []).map((x) => x[0]));
        for (const id of new Set(
          (shop.scrolls_offered ?? []).map((x) => x[0]),
        )) {
          const roll = ids[id]?.replace(affix, "");
          if (!skill(roll)) continue;
          add((allRolls[roll] ??= [0, 0]), +taken.has(id));
          if (build) add((build.rolls[roll] ??= [0, 0]), +taken.has(id));
        }
      }
      // Gear after the last shop.
      if (p.rounds?.[13]) {
        hero.runs++;
        if (build) build.runs++;
        for (const key of new Set(held(13)))
          for (const t of build ? [hero.end, build.end] : [hero.end])
            t[key] = (t[key] ?? 0) + 1;
      }
    }
  }
}
const logit = (x) => Math.log(x / (1 - x));
/** Tenths of a log odds step above or below the average of the same list. */
function relative(rows) {
  const n = rows.reduce((t, r) => t + r.n, 0);
  const mean = rows.reduce((t, r) => t + r.v * r.n, 0) / n;
  return Object.fromEntries(
    rows
      .sort((a, b) => b.v - a.v)
      .map((r) => [r.key, Math.round((r.v - mean) * 10)]),
  );
}
// Something seen little on this hero leans on how everyone treats it.
const near = ([n, y], usual) => logit((y + 30 * usual) / (n + 30));
const share = (end, runs, least) =>
  Object.fromEntries(
    Object.entries(end)
      .map(([key, n]) => [key, Math.round((n / runs) * 100)])
      .filter(([key, n]) => n >= least && fullRecipes[key]?.length)
      .sort((a, b) => b[1] - a[1]),
  );
const result = {};
for (const name of Object.keys(heroes).sort()) {
  const { runs, cards, end, lean, builds } = heroes[name];
  const total = Object.values(lean[""]).reduce((a, b) => a + b, 0);
  result[name] = {
    steps: [0, 1, 2].map((step) =>
      relative(
        Object.entries(cards)
          .filter(([, r]) => r[step][0] >= 40)
          .map(([key, r]) => {
            const all = everyone[key][step];
            return {
              key,
              n: r[step][0],
              v: near(r[step], (all[1] + 2) / (all[0] + 15)),
            };
          }),
      ),
    ),
    end: share(end, runs, 8),
    // Which ability winners build around, in percent, by first souvenir. A rare
    // souvenir stays close to what the hero usually does.
    lean: Object.fromEntries(
      Object.entries(lean).map(([opener, row]) => {
        const n = Object.values(row).reduce((a, b) => a + b, 0);
        return [
          opener,
          Object.fromEntries(
            Object.entries(lean[""])
              .map(([ability, usual]) => [
                ability,
                Math.round(
                  (100 * ((row[ability] ?? 0) + (40 * usual) / total)) /
                    (n + 40),
                ),
              ])
              .filter(([, v]) => v >= 3)
              .sort((a, b) => b[1] - a[1]),
          ),
        ];
      }),
    ),
    builds: Object.fromEntries(
      Object.entries(builds)
        .filter(([, b]) => b.runs >= 60)
        .map(([ability, b]) => [
          ability,
          {
            end: share(b.end, b.runs, 8),
            rolls: relative(
              Object.entries(b.rolls)
                .filter(([, r]) => r[0] >= 15)
                .map(([key, r]) => ({
                  key,
                  n: r[0],
                  v: near(r, (allRolls[key][1] + 6) / (allRolls[key][0] + 20)),
                })),
            ),
          },
        ]),
    ),
  };
}
writeFileSync(out, JSON.stringify(result) + "\n");
console.log({ games, heroes: Object.keys(result).length });
