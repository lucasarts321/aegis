import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { pictures } from "./pictures.mjs";
import { completedRuns } from "../src/run-journal.ts";
import { mentionFinder } from "../src/mentions.ts";
import { boardSouvenirs } from "../src/scoreboard-icons.ts";
import { readScoreboard } from "../src/scoreboard.ts";
import {
  detailsFor,
  enrich,
  gaps,
  merge,
  unfinished,
} from "../src/run-details.ts";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const entries = ["midway", "dota"].flatMap((collection) =>
  read(`reference/${collection}/catalog.json`).map((e) => ({
    ...e,
    collection,
  })),
);
const names = new Map(
  entries.map((e) => [[e.collection, e.kind, e.key].join("/"), e.name]),
);
const label = (ids) => ids.map((id) => names.get(id));
const relic = (name) => "midway/souvenir/dark_carnival_relic_" + name;
const find = mentionFinder(entries);
// The last record Dota sent for four real matches. Match IDs were replaced.
const endings = read("tests/run-endings.json");
const minute = 60_000;

test("Real endings give the result, hero and final items, won or lost", () => {
  const runs = completedRuns(endings, entries);
  assert.deepEqual(
    runs.map((r) => [r.hero, r.outcome, label(r.gear)]),
    [
      [
        "Venomancer",
        "Win",
        [
          "Point Booster",
          "Glimmer Cape",
          "Eul's Scepter of Divinity",
          "Kaya and Sange",
          "Shiva's Guard",
          "Guardian Greaves",
        ],
      ],
      [
        "Spirit Breaker",
        "Loss",
        runs[1].gear.length === 6 ? label(runs[1].gear) : "six items",
      ],
      ["Dawnbreaker", "Loss", label(runs[2].gear)],
      [
        "Hoodwink",
        "Loss",
        [
          "Dragon Lance",
          "Butterfly",
          "Daedalus",
          "Mage Slayer",
          "Power Treads",
          "Watcher's Gaze",
        ],
      ],
    ],
  );
  assert.equal(runs[2].gear.length, 4);
  assert.ok(runs.every((r) => /^\d+$/.test(r.deaths) && r.at > 0));
});

test("What was read during play joins the result, first souvenir included", () => {
  const [win] = completedRuns(endings, entries);
  const session = endings[0].session;
  let rows = merge([], { session, hero: "Venomancer", souvenirs: [] }, 1000);
  rows = merge(
    rows,
    {
      session,
      hero: "Venomancer",
      match: win.matchId,
      souvenirs: [relic("serpent_locket")],
      opener: relic("serpent_locket"),
    },
    2000,
  );
  rows = merge(
    rows,
    {
      session,
      hero: "Venomancer",
      souvenirs: [relic("serpent_locket"), relic("nesting_urn")],
      augments: { [win.gear[3]]: ["+10% damage"], "midway/item/boots": ["x"] },
    },
    3000,
  );
  // Aegis restarting with nothing read yet must not erase it.
  rows = merge(rows, { session, hero: "Venomancer", souvenirs: [] }, 4000);
  const run = enrich(win, win, rows, find);
  assert.deepEqual(label(run.souvenirs), ["Serpent Locket", "Nesting Urn"]);
  assert.equal(run.opener, relic("serpent_locket"));
  assert.deepEqual(run.augments, { [win.gear[3]]: ["+10% damage"] });
  assert.deepEqual(gaps(run), ["counts"]);
});

test("A disconnect splits a match in two sessions and loses nothing", () => {
  let rows = merge(
    [],
    {
      session: 1,
      match: "9000000001",
      hero: "Axe",
      souvenirs: [relic("caustic_finale")],
      opener: relic("caustic_finale"),
      gear: ["midway/item/boots"],
    },
    minute,
  );
  rows = merge(
    rows,
    {
      session: 2,
      match: "9000000001",
      hero: "Axe",
      souvenirs: [relic("nesting_urn")],
    },
    9 * minute,
  );
  const seen = detailsFor(rows, "9000000001");
  assert.deepEqual(seen.souvenirs, [
    relic("caustic_finale"),
    relic("nesting_urn"),
  ]);
  assert.equal(seen.opener, relic("caustic_finale"));
  assert.deepEqual(seen.gear, ["midway/item/boots"]);
  // No result ever arrived, so the run says so instead of vanishing.
  const list = (playing, now, over) =>
    unfinished(rows, new Set(), playing, now, over);
  assert.deepEqual(list("9000000001", 20 * minute), []);
  assert.deepEqual(list(undefined, 9 * minute + 5000), []);
  assert.equal(
    list(undefined, 9 * minute + 5000, new Set(["9000000001"])).length,
    1,
  );
  const [run] = list(undefined, 20 * minute);
  assert.equal(run.outcome, "Result unknown");
  assert.deepEqual(gaps(enrich(run, undefined, rows, find)), [
    "result",
    "counts",
  ]);
  assert.deepEqual(
    unfinished(rows, new Set(["9000000001"]), undefined, 20 * minute),
    [],
  );
});

test("Edited values stay, and notes still name the build of an older run", () => {
  const hoodwink = completedRuns(endings, entries).at(-1);
  const edited = {
    ...hoodwink,
    outcome: "Win",
    deaths: "3",
    souvenirs: [relic("seed_repeater")],
    opener: relic("seed_repeater"),
  };
  const run = enrich(edited, hoodwink, [], find);
  assert.equal(run.outcome, "Win");
  assert.equal(run.deaths, "3");
  const old = enrich(
    {
      hero: "Hoodwink",
      outcome: "Loss",
      notes: "Seed Repeater. Kaya and Sange, Pipe.",
    },
    undefined,
    [],
    find,
  );
  assert.equal(old.opener, relic("seed_repeater"));
  assert.deepEqual(label(old.gear), ["Kaya and Sange", "Pipe of Insight"]);
});

test(
  "Souvenir badges on the scoreboard are read per hero",
  pictures,
  async () => {
    const scan = { ...read("tests/scoreboard.json"), preview: "" };
    const heroes = entries
      .filter((e) => e.kind === "hero" && e.collection === "midway")
      .map((e) => e.name);
    const board = readScoreboard(scan, heroes);
    const width = 1400,
      height = 586,
      k = width / scan.width,
      u = height / 1080;
    const data = Buffer.alloc(width * height * 3, 30);
    const size = Math.round(41 * u);
    async function badge(name, cx, cy) {
      const row = entries.find((e) => e.name === name && e.kind === "souvenir");
      const raw = await sharp("reference/" + row.path)
        .resize(size, size, { fit: "cover" })
        .removeAlpha()
        .raw()
        .toBuffer();
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          for (let c = 0; c < 3; c++)
            data[
              3 *
                ((Math.round(cy - size / 2) + y) * width +
                  Math.round(cx - size / 2) +
                  x) +
                c
            ] = raw[3 * (y * size + x) + c];
    }
    const column = board.columns.get("Hoodwink");
    const heading = scan.words.find(
      (w) =>
        /^souvenirs$/i.test(w.text) && w.x > column.from && w.x < column.to,
    );
    const cx = (heading.x + heading.w / 2) * k,
      cy = (heading.y + heading.h / 2) * k + 41 * u;
    await badge("Seed Repeater", cx, cy);
    const pixels = async () => ({
      width,
      height,
      data: await sharp(data, { raw: { width, height, channels: 3 } })
        .ensureAlpha()
        .raw()
        .toBuffer(),
    });
    const seen = async (hero) =>
      boardSouvenirs(
        scan,
        entries,
        hero,
        board.columns.get(hero),
        await pixels(),
      ).map((e) => e.name);
    assert.deepEqual(await seen("Hoodwink"), ["Seed Repeater"]);
    assert.deepEqual(await seen("Lina"), []);
  },
);

test("A teammate named in the notes is not a souvenir", () => {
  const run = enrich(
    {
      hero: "Hoodwink",
      outcome: "Loss",
      notes: "Butterfly. Seed Repeater. Boss damage was 30,272 for Axe.",
    },
    undefined,
    [],
    find,
  );
  assert.deepEqual(label(run.souvenirs), ["Seed Repeater"]);
  assert.equal(run.opener, relic("seed_repeater"));
});
