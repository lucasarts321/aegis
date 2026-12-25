import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseReport } from "../src/report-text.ts";

const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync(
      new URL("../reference/" + collection + "/catalog.json", import.meta.url),
      "utf8",
    ),
  ).map((entry) => ({ ...entry, collection })),
);
const parse = (text) => parseReport(text, entries);

test("Navigation headings and a second report are outside the selected run", () => {
  const text = [
    "Home",
    "Items",
    "Souvenirs",
    "Player Builds",
    "Waves • Hoodwink • Run Report",
    "Axe",
    "Equipment & augments",
    "Daedalus",
    "Item Base StatsStats and passive values +25%",
    "Another · Mars · Run Report",
    "Damage: 111",
    "Items: Ballista",
  ].join("\n");
  assert.deepEqual(parse(text), {
    hero: "Hoodwink",
    items: ["Daedalus"],
    statsOn: ["Daedalus"],
  });
  assert.deepEqual(parse("Damage\n- 125\nBoss damage: -9"), {});
});

test("A copied report uses the selected hero, separate totals, and only confirmed socket hosts", () => {
  const result = parse(
    [
      "Home",
      "Player Builds",
      "Acorns · Hoodwink · Run Report",
      "Difficulty 5 · Puppet King",
      "By Player · Match #999999****",
      "Axe",
      "Lina",
      "Hoodwink",
      "Mars",
      "Hoodwink",
      "View Hoodwink Hero Guide →",
      "Run time",
      "41:15",
      "Difficulty",
      "5 · Puppet King",
      "Final Boss defeat time",
      "0m 55s",
      "Damage",
      "1,638,455 (46.8%)",
      "Boss damage",
      "255,113 (82.5%)",
      "Kills",
      "1,000",
      "Damage breakdown",
      "Total damage",
      "Cogliacci",
      "Total1,638,455 7 sources",
      "Power Treads",
      "Maelstrom",
      "Total212,291 4 sources",
      "Basic attacks Attack 103,92149.0%",
      "Augments",
      "Souvenir augments",
      "Seed Repeater",
      "Souvenir",
      "5 augments",
      "Acorn shot chance+54%",
      "Hero abilities",
      "Acorn Shot",
      "Other augments",
      "Item Base Stats",
      "Equipment & augments",
      "Power Treads",
      "Bushwhack — Radius Radius +50 Common×1",
      "Daedalus",
      "Item Base Stats Stats and passive values +157%",
      "Item Base Stats Stats +50%",
      "Ballista",
      "Seed Repeater — Chance Acorn shot chance +9%",
      "Similar builds",
      "Team Damage 777,777",
      "Boss Damage 222,334",
      "Souvenirs: Axe",
      "Items: Dragon Lance",
    ].join("\r\n"),
  );
  assert.deepEqual(result, {
    hero: "Hoodwink",
    difficulty: 5,
    seconds: 2475,
    damage: 1638455,
    boss: 255113,
    finalBoss: 212291,
    items: ["Power Treads", "Daedalus", "Ballista"],
    souvenirs: ["Seed Repeater"],
    statsOn: ["Daedalus"],
  });
});

test("Manual labels support curly apostrophes, multiple selections and a zero boss result", () => {
  assert.deepEqual(
    parse(
      "Hero: Bex & Bogg; Difficulty: 6; Run time: 1:02:03; Damage: 102,000; Boss damage: 0; Final Boss DMG: 0\nITEMS: Daedalus, Watcher’s Gaze, EUL’S SCEPTER OF DIVINITY, Daedalus\nSouvenirs: Axe | Side Gunner\nStats on: Daedalus, Fluffy Hat",
    ),
    {
      hero: "Bex & Bogg",
      difficulty: 6,
      seconds: 3723,
      damage: 102000,
      boss: 0,
      finalBoss: 0,
      items: ["Daedalus", "Watcher's Gaze", "Eul's Scepter of Divinity"],
      souvenirs: ["Axe", "Side Gunner"],
      statsOn: ["Daedalus"],
    },
  );
  assert.deepEqual(
    parse(
      "Hero\tAxe\nDuration: 49m 13s\nGear\nAghanim’s Shard\nItem Base Stats on: Aghanim's Shard",
    ),
    {
      hero: "Axe",
      seconds: 2953,
      items: ["Aghanim's Shard"],
      statsOn: ["Aghanim's Shard"],
    },
  );
});

test("Never guess a score from an abbreviated, partial, malformed or unrelated number", () => {
  for (const invalid of [
    "1.31M",
    "44.9K",
    "3,25,555",
    "1.5",
    "2 300",
    "3,300 / 4,000",
    "120%",
    "-10",
    "+3",
    "9e3",
    "1,238 (23)",
    "123x10",
    "00012",
    "30,000,000,000",
    "55s",
  ])
    assert.deepEqual(parse("Damage: " + invalid), {}, invalid);
  for (const invalid of [
    "1m 60s",
    "5:65",
    "2:90:04",
    "0:00",
    "8:9",
    "03:20 fastest",
    "-1:00",
  ])
    assert.deepEqual(parse("Run time: " + invalid), {}, invalid);
  assert.deepEqual(
    parse(
      "Difficulty 6+\nDamage taken: 420\nTeam Damage: 6789\nBoss Share: 23%\nFinal boss defeat time: 21s\nHelm of Iron Will\nMatch #12345",
    ),
    {},
  );
});

test("An abbreviated or incomplete breakdown cannot substitute for final boss data", () => {
  for (const lines of [
    ["Cogliacci", "Total1,200 3 sources"],
    ["Cogliacci", "Total1,250 3 sources", "Total100 2 sources"],
    ["Acorn Shot", "Total1,200 3 sources", "Total100 2 sources"],
    ["Cogliacci", "Total1,200 3 sources", "Total1,001 2 sources"],
  ])
    assert.deepEqual(
      parse(
        ["Damage 1200", "Boss damage 1000", "Damage breakdown", ...lines].join(
          "\n",
        ),
      ),
      { damage: 1200, boss: 1000 },
    );
});

test("A multiline breakdown can be followed immediately by equipment", () => {
  assert.deepEqual(
    parse(
      [
        "Hoodwink · Run Report",
        "Total damage: 2,127,837",
        "Boss damage: 225,256",
        "Damage breakdown",
        "Total damage Cogliacci",
        "Total",
        "2,127,837",
        "7",
        "sources",
        "Ballista",
        "Total 186,551",
        "4 sources",
        "Equipment",
        "- Daedalus",
        "2 augments",
        "Item Base Stats",
        "Stats and passive values +157%",
        "Souvenirs: Seed Repeater",
      ].join("\n"),
    ),
    {
      hero: "Hoodwink",
      damage: 2127837,
      boss: 225256,
      finalBoss: 186551,
      items: ["Daedalus"],
      statsOn: ["Daedalus"],
      souvenirs: ["Seed Repeater"],
    },
  );
});

test("Unrecognized names, copied notes and temporary items do not become recommendations", () => {
  const text =
    "Items: Fragile Egg, Augment, Extra life, Power Treads, Bogus\nUnknown Blade\nItem Base Stats +25%\nNotes\nBallista\nHero abilities\nSeed Repeater";
  assert.deepEqual(parse(text), { items: ["Power Treads"] });
  assert.deepEqual(parse("Hero: Axe\nDamage: 20\nDamage: 44\nHero: Lina"), {});
  assert.deepEqual(parse("Hero: Axe\nBoss Damage: 20\nBoss damage: 30"), {
    hero: "Axe",
  });
  assert.deepEqual(
    parse(
      "https://midwaymadness.org/en/publications/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee/\n<script></script>",
    ),
    {},
  );
  assert.deepEqual(parse("Hero: Mars\n" + "a".repeat(120001)), {});
});
