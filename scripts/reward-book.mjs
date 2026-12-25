// Run from MidwayCoach with Node 24. Reads only the validated Puppet King
// database and its local batch cache. Never uses final relics to infer order.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { join } from "node:path";
import assert from "node:assert/strict";

const catalog = JSON.parse(
  readFileSync(new URL("../reference/midway/catalog.json", import.meta.url)),
);
const names = (kind) =>
  new Map(
    catalog
      .filter((x) => x.kind === kind)
      .map((x) => [
        (kind === "hero" ? "npc_dota_hero_" : "item_") + x.key,
        x.name,
      ]),
  );
const heroes = names("hero"),
  relics = names("souvenir");
// item_dark_carnival_relic_* IDs from the installed Dark Carnival
// scripts/npc/npc_ability_ids_custom.txt. Covers inactive relics too.
// Shop records can overlap rounds. Only presence, never multiplicity, matters.
const souvenirIDs = new Set(
  "12105,12358,12359,12360,12361,12362,12363,12364,12365,12366,12367,12368,12369,12370,12371,12372,12373,12374,12375,12376,12377,12378,12380,12381,12382,12383,12384,12385,12386,12387,12388,12389,12390,12391,12392,12393,12394,12395,12396,12397,12398,12399,12400,12401,12402,12403,12404,12405,12406,12407,12408,12409,12410,12411,12412,12413,12414,12415,12416,12417,12418,12419,12420,12421,12423,12424,12425,12426,12427,12428,12429,12430,12431,12432,12433,12434,12435,12436,12437,12438,12439,12440,12441,12442,12443,12444,12512,12513,12692,12693,12694,12784,12841,12842,12843,12844,12859,12861,12868,12869,12919,12920,12923,13014,13015,13016,13017,13018,13019,13020,13033,13037,13038,13039,13040,13041,13042,13043,13044,13054,13056,13058,13060,13062,13064,13066,13068,13072,13074,13077,13079,13083,13084,13085,13086,13091,13093,13095,13097,13099,13101,13103,13105,13114,13115,13116,13120,13122,13127,13128,13129,13154,13167,13172,13173,13174,13178,13187,13188,13204,13205,13206,13207,13218,13233,13239,13273,13274,13275,13276,13342,13343,13344,13345,13358,13359,13360,13361,13417,13439,13443,13444,13486,13487,13488,13489"
    .split(",")
    .map(Number),
);
const upgrade = "souvenir_augment",
  dealer = "SouvenirDealer";
const valid = (s) => typeof s === "string" && /^\w{1,96}$/.test(s);
function confirmed(d) {
  return (
    d.picked &&
    Array.isArray(d.offered) &&
    d.offered.filter(
      (o) => o.option === d.picked.option && o.item === d.picked.item,
    ).length === 1
  );
}
function board(d) {
  if (!confirmed(d) || d.offered.length !== 3) return;
  const options = new Map(d.offered.map((o) => [o.option, o.item]));
  const names = [
    relics.get(options.get("buy")),
    relics.get(options.get("buy_second")),
  ];
  if (
    options.get(upgrade) !== null ||
    !names.every(Boolean) ||
    names[0] === names[1]
  )
    return;
  return names;
}

// Evaluate only information available by each dealer visit. The existing
// archive supplies an independently checked opener and match outcome.
export function visits(p, opener) {
  if (!opener || !Array.isArray(p.dialogs) || !Array.isArray(p.shop)) return [];
  const ds = p.dialogs;
  const doors = ds.filter((d) => d.npc === "DoorPrize" && d.round === 0);
  if (
    doors.length !== 1 ||
    !confirmed(doors[0]) ||
    relics.get(doors[0].picked.item) !== opener
  )
    return [];
  const result = [];
  for (const round of [4, 9]) {
    const prior = ds.filter((d) => d.round <= round && d.npc === dealer);
    const here = prior.filter((d) => d.round === round);
    if (here.length !== 1 || prior.length !== (round === 4 ? 1 : 2)) continue;
    // Round 9 is comparable only after an explicit round 4 roll. Never
    // interpret a missing dialog as proof the player declined a souvenir.
    if (
      round === 9 &&
      !prior.some(
        (d) => d.round === 4 && board(d) && d.picked.option === upgrade,
      )
    )
      continue;
    const choices = board(here[0]);
    if (!choices || choices.includes(opener)) continue;
    if (
      ds.some(
        (d) =>
          d.round <= round &&
          d !== doors[0] &&
          d.npc !== dealer &&
          (d.npc === "DoorPrize" ||
            d.picked?.item?.startsWith("item_dark_carnival_relic_") ||
            /relic|souvenir/i.test(d.picked?.option ?? "")),
      )
    )
      continue;
    const shops = p.shop.filter(
      (s) => Number.isInteger(s.round) && s.round >= 1 && s.round <= round,
    );
    if (
      new Set(shops.map((s) => s.round)).size !== round ||
      shops.some((s) =>
        [s.bought, s.lto_bought].some(
          (ids) =>
            !Array.isArray(ids) ||
            ids.some((id) => !Number.isInteger(id) || souvenirIDs.has(id)),
        ),
      )
    )
      continue;
    const pick = here[0].picked;
    result.push({
      round,
      choices,
      pick: pick.option === upgrade ? null : relics.get(pick.item),
    });
  }
  return result;
}

export function addVisit(pairs, hero, opener, { round, choices, pick }, won) {
  for (const name of choices) {
    if (pick !== null && pick !== name) continue;
    const key = JSON.stringify([hero, opener, round, name]);
    const row = pairs.get(key) ?? {
      hero,
      opener,
      round,
      name,
      choose: [0, 0],
      roll: [0, 0],
    };
    row[pick === null ? "roll" : "choose"][won ? 0 : 1]++;
    pairs.set(key, row);
  }
}

function countEvents(events, dialogs) {
  for (const d of dialogs) {
    const { npc, round } = d;
    if (
      npc === "DoorPrize" ||
      !valid(npc) ||
      !Number.isInteger(round) ||
      round < 0 ||
      round > 15 ||
      !Array.isArray(d.offered)
    )
      continue;
    const pick = confirmed(d) ? d.picked.option : null;
    for (const option of new Set(
      d.offered.map((o) => o.option).filter(valid),
    )) {
      const key = [npc, round, option].join("|");
      const row = events.get(key) ?? {
        npc,
        round,
        option,
        offered: 0,
        picked: 0,
      };
      row.offered++;
      if (pick === option) row.picked++;
      events.set(key, row);
    }
  }
}

async function main() {
  const cache = process.argv[2] ?? ".work/puppet-archive";
  const db = new DatabaseSync(".work/puppet-king/PuppetKing.sqlite3", {
    readOnly: true,
  });
  const matches = new Map(),
    pairs = new Map(),
    events = new Map();
  db.exec("BEGIN");
  const files = db
    .prepare("SELECT id,file,digest,bytes,published FROM batches ORDER BY id")
    .all();
  for (const { id, batch, win, round, slot, hero, opener } of db
    .prepare(
      "SELECT m.id,m.batch,m.win,m.round,p.slot,p.hero,p.opener FROM matches m JOIN players p ON p.match_id=m.id WHERE m.conflict=0",
    )
    .iterate()) {
    const m = matches.get(id) ?? { batch, win, round, slots: [] };
    m.slots[slot] = { hero, opener };
    matches.set(id, m);
  }
  db.close();
  const meta = {
    date: files
      .map((x) => x.published)
      .sort()
      .at(-1),
    files: files.length,
    matches: matches.size,
    builds: 0,
    visits: { 4: 0, 9: 0 },
  };
  for (const b of files) {
    assert(/^rows-[a-zA-Z0-9_-]+\.jsonl\.gz$/.test(b.file));
    const buffer = readFileSync(join(cache, "batches", b.file));
    assert.equal(buffer.length, b.bytes);
    assert.equal(
      "sha256:" + createHash("sha256").update(buffer).digest("hex"),
      b.digest,
    );
    const stream = Readable.from([buffer]).pipe(
      createGunzip({ chunkSize: 262144 }),
    );
    let bytes = 0;
    stream.on("data", (chunk) => {
      bytes += chunk.length;
      assert(bytes <= 1400000000);
    });
    for await (const line of createInterface({
      input: stream,
      crlfDelay: Infinity,
    })) {
      if (
        !line.trim() ||
        (!line.startsWith('{"difficulty":5,') &&
          /^\{"difficulty":\d+,/.test(line))
      )
        continue;
      assert(line.length <= 2000000);
      const row = JSON.parse(line),
        id = Number(row.match_id),
        m = matches.get(id);
      if (row.difficulty !== 5 || !m || m.batch !== b.id) continue;
      matches.delete(id);
      assert.equal(row.winner, m.win ? 2 : 3);
      assert.equal(row.max_round, m.round);
      assert.equal(
        row.players
          .map((p) => p.slot)
          .sort()
          .join(),
        "0,1,2,3",
      );
      for (const p of row.players) {
        const { hero, opener } = m.slots[p.slot];
        assert.equal(heroes.get(p.hero), hero);
        meta.builds++;
        countEvents(events, p.dialogs ?? []);
        if (m.round !== 15 || !opener) continue;
        for (const visit of visits(p, opener)) {
          meta.visits[visit.round]++;
          addVisit(pairs, hero, opener, visit, m.win);
        }
      }
    }
  }
  assert.equal(matches.size, 0);
  assert.equal(meta.builds, 4 * meta.matches);
  const sort = (a) =>
    Array.from(a)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, v]) => v);
  const output = {
    meta,
    pairs: sort(pairs).filter(
      (x) => x.choose.some(Boolean) && x.roll.some(Boolean),
    ),
    events: sort(events),
  };
  assert(output.pairs.length && output.events.length);
  const file = "public/rewards.json";
  writeFileSync(file + ".new", JSON.stringify(output));
  renameSync(file + ".new", file);
  console.log(
    meta,
    output.pairs.length,
    "pairs",
    output.events.length,
    "events",
  );
}

if (import.meta.main) await main();
