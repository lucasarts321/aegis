import test from "node:test";
import assert from "node:assert/strict";
import { checkStats, gain, gapPoints, sheet, statLine } from "../src/stats.ts";
import { engineTotal } from "../src/engine.ts";
import { HudWatch, readHud } from "../src/hud.ts";
import { plan } from "../src/shop.ts";
import { loadCatalog } from "../scripts/plans/catalog.mjs";

const catalog = loadCatalog();
const item = (key) =>
  catalog.find(
    (e) => e.collection === "midway" && e.kind === "item" && e.key === key,
  );

test("Hero and item stats add up to what Dota showed in recorded shops", () => {
  // Hoodwink at level 16 in a recorded run: 304 speed, 23 armor, 204 damage.
  const s = sheet("Hoodwink", 16, [
    "blades_of_attack",
    "butterfly",
    "dragon_lance",
    "power_treads",
    "wraith_band",
  ]);
  assert.ok(Math.abs(s.speed - 304) <= 5, "speed " + s.speed);
  assert.ok(Math.abs(s.armor - 23) <= 2, "armor " + s.armor);
  assert.ok(Math.abs(s.damage - 204) <= 15, "damage " + s.damage);
  // Spirit Breaker at level 6 with a Shawl: 1,098 health and 35% resistance.
  const b = sheet("Spirit Breaker", 6, ["boots", "shawl", "wind_lace"]);
  assert.ok(Math.abs(b.health - 1098) <= 10, "health " + b.health);
  assert.ok(Math.abs(b.magic - 35) <= 2, "resistance " + b.magic);
});

test("Only a number read from the game proves a gap", () => {
  const keys = ["boots", "shawl", "wind_lace"];
  const sums = checkStats("Spirit Breaker", 12, keys);
  assert.ok(sums.checks.some((c) => c.stat === "armor" && c.state === "low"));
  assert.equal(statLine("Spirit Breaker", sums), undefined);
  const adds = gain("Spirit Breaker", 12, keys, "shivas_guard");
  assert.equal(gapPoints(sums, adds).points, 0);
  const read = checkStats("Spirit Breaker", 12, keys, { armor: 7 });
  assert.match(statLine("Spirit Breaker", read), /^Armor is low: 7\. Winning/);
  assert.ok(gapPoints(read, adds).points > 0);
  // Old Pebble's armor is on screen, so nothing is missing.
  const pebble = checkStats("Spirit Breaker", 12, keys, { armor: 30 });
  assert.equal(statLine("Spirit Breaker", pebble), undefined);
  assert.equal(gapPoints(pebble, adds).points, 0);
  // A lost digit is no reading.
  const lost = checkStats("Hoodwink", 16, ["butterfly"], { damage: 13 });
  assert.equal(lost.checks.find((c) => c.stat === "damage").real, false);
});

test("Resistance items earn nothing extra for a hero they don't help", () => {
  const input = {
    hero: "Hoodwink",
    round: "shop",
    gold: 3000,
    lives: 2,
    owned: [item("power_treads"), item("dragon_lance")],
    offers: [{ entry: item("pipe"), cost: 1700 }],
    context: { stage: "wave" },
    catalog,
  };
  const score = (x) => plan({ ...input, ...x }).ranked[0].score;
  assert.ok(score({ stats: { level: 12 } }) < score({}) - 15);
  // Techies' public runs did better with resistance, so it keeps its points
  // and a real gap adds to them.
  const techies = (stats) =>
    plan({ ...input, hero: "Techies", stats }).ranked[0];
  // With a level the look ahead over the run also moves the score, so compare
  // the resistance reason itself.
  const guards = (r) => r.reasons.some((t) => /defensive gap/.test(t));
  assert.equal(guards(techies({ level: 14 })), guards(techies()));
  const low = techies({ level: 14, magic: 27 });
  assert.ok(low.score >= techies({ level: 14 }).score);
  assert.ok(
    low.reasons.some((r) => /magic resistance, which you’re low on/.test(r)),
  );
});

test("Every hero has usable targets", () => {
  const names = catalog
    .filter((e) => e.collection === "midway" && e.kind === "hero")
    .map((e) => e.name);
  assert.equal(names.length, 31);
  for (const hero of names)
    for (let level = 1; level <= 30; level++) {
      const { checks } = checkStats(hero, level, []);
      for (const c of checks) {
        assert.ok(c.low <= c.fine, hero + " " + c.stat + " " + level);
        assert.ok(Number.isFinite(c.low) && Number.isFinite(c.fine));
      }
    }
  assert.match(
    statLine(
      "Dark Seer",
      checkStats("Dark Seer", 12, [], { magic: 27, armor: 90 }),
    ),
    /^Magic resistance is low: 27%\. Dark Seer runs that raised it/,
  );
  // Too early for anyone to own a resistance item.
  assert.equal(
    checkStats("Dark Seer", 1, []).checks.find((c) => c.stat === "magic").state,
    "fine",
  );
});

test("The first souvenir's total counts read augments and flags unread ones", () => {
  const row = (occupied, ...effects) => ({
    occupied,
    empty: 0,
    bindings: effects.map((effect) => ({ effect })),
  });
  const rows = [
    row(1, "Seed Repeater · Acorn Shot chance +9% / Movement speed -12"),
    row(1, "Sharpshooter · Max damage +440"),
  ];
  assert.equal(engineTotal(rows, "Seed Repeater"), "33% Acorn Shot chance");
  assert.equal(
    engineTotal([...rows, row(1)], "Seed Repeater"),
    "33%+ Acorn Shot chance",
  );
  assert.equal(engineTotal(rows, "Vera's Veil"), undefined);
});

test("Damage and armor include the green bonus, or stay unread", () => {
  const hero = catalog.find(
    (e) => e.kind === "hero" && e.name === "Dawnbreaker",
  );
  const word = (text, x, y, w = 20) => ({
    text,
    x: 1720 + x - w / 2,
    y: y - 10,
    w,
    h: 20,
  });
  const read = (...words) =>
    readHud(
      {
        width: 3440,
        height: 1440,
        words: [word("DAWNBREAKER", 1314 - 1720, 1234, 120)],
        statWords: words,
      },
      [hero],
      "Dawnbreaker",
    );
  assert.equal(
    read(
      word("198", -370, 1270),
      word("+", -366, 1270),
      word("+219", -350, 1270),
    ).damage,
    417,
  );
  assert.equal(read(word("28", -350, 1329)).armor, 28);
  // The bonus is there, but its digit was not read.
  assert.equal(
    read(word("4", -370, 1329), word("+", -364, 1329)).armor,
    undefined,
  );
  const watch = new HudWatch();
  watch.step({ armor: 28 });
  assert.equal(watch.step({ armor: 28 }).armor, 28);
  let last;
  for (let i = 0; i < 8; i++) last = watch.step({});
  assert.equal(last.armor, undefined);
});
