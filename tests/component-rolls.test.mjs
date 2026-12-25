import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { componentRolls } from "../src/component-rolls.ts";

const entries = ["dota", "midway"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const word = (text, x, y, w = 60, h = 13) => ({ text, x, y, w, h });
const total = [word("TOTAL:", 1021, 340), word("TOTAL:", 1424, 340)];
const shop = (words, componentWords = []) => ({
  width: 3440,
  height: 1440,
  preview: "",
  words: [...total, ...words],
  componentWords,
});
const read = (scan, hero = "Hoodwink") => componentRolls(scan, entries, hero);
const recipe = [
  word("PERSEVERANCE", 1014, 167),
  word("RING OF HEALTH", 1045, 401),
  word("ACORN SHOT", 960, 470),
  word("BONUS DAMAGE: +90", 961, 502),
  word("BASE DAMAGE: +10%", 961, 522),
  word("UNCOMMON", 1061, 555, 105),
  word("VOID STONE", 1044, 621),
  word("ACORN SHOT", 960, 690),
  word("BOUNCE COUNT: +2", 961, 722),
  word("UNCOMMON", 1061, 775, 105),
];
const upgrade = [
  word("MAGE SLAYER", 1024, 167),
  word("PERSEVERANCE", 1044, 404),
  word("CLOAK", 1044, 496),
  word("SPELL AMPLIFICATION:", 961, 591),
  word("ELDRITCH", 1073, 650, 80),
  word("BLADES OF ATTACK", 1045, 716),
  word("ORB OF VENOM", 1044, 813),
  word("SCURRY", 960, 882),
  word("BUFF DURATION: +3", 961, 915),
  word("LEGENDARY", 1056, 968, 114),
];
const retry = [
  word("OWNED", 1044, 426),
  word("SPELL AMPLIFICATION:", 960.5, 591.5),
  word("-2%", 1142, 591.5),
];

test("A full ingredient card keeps both signed stats and establishes no slot", () => {
  const [bundle] = read(shop(recipe));
  assert.equal(bundle.host, "midway/item/pers");
  assert.deepEqual(
    bundle.parts.map((p) => p.host),
    ["midway/item/ring_of_health", "dota/item/void_stone"],
  );
  assert.deepEqual(
    bundle.parts.map((p) => p.roll.effect),
    [
      "Acorn Shot · Bonus damage +90 / Base damage +10%",
      "Acorn Shot · Bounce count +2",
    ],
  );
  for (const { roll } of bundle.parts) {
    assert.equal(roll.complete, true);
    assert.equal(roll.curse, "none");
    assert.equal(roll.slot, -1);
    assert.equal(roll.index, -1);
  }
});

test("A nested recipe distinguishes explicit ownership, an unrolled item, a penalty and a positive card", () => {
  const [bundle] = read(shop(upgrade, retry));
  assert.equal(bundle.host, "midway/item/mage_slayer");
  const [old, red, plain, gold] = bundle.parts;
  assert.deepEqual(old, { host: "midway/item/pers", owned: true });
  assert.deepEqual(plain, { host: "dota/item/blades_of_attack" });
  assert.equal(red.host, "midway/item/cloak");
  assert.equal(red.roll.complete, true);
  assert.equal(red.roll.curse, "full");
  assert.equal(red.roll.effect, "Eldritch · Spell amplification -2%");
  assert.equal(gold.host, "dota/item/orb_of_venom");
  assert.equal(gold.roll.effect, "Scurry · Buff duration +3");
  assert.equal(gold.roll.complete, true);
});

test("Read independent columns and center the geometry at a different aspect ratio", () => {
  const move = (w) => ({ ...w, x: w.x + 403 });
  const frame = shop([...recipe, ...upgrade.map(move)], retry.map(move));
  const scale = (w) => ({
    ...w,
    x: (w.x - 1720) * 0.75 + 960,
    y: w.y * 0.75,
    h: w.h * 0.75,
    w: w.w * 0.75,
  });
  const scaled = {
    ...frame,
    width: 1920,
    height: 1080,
    words: frame.words.map(scale),
    componentWords: frame.componentWords.map(scale),
  };
  const expected = [...read(shop(recipe)), ...read(shop(upgrade, retry))];
  assert.deepEqual(read(frame), expected);
  assert.deepEqual(read(scaled), expected);
});

test("Missing, contradictory or unrelated text cannot supply a signed roll or ownership", () => {
  const [bundle] = read(shop(upgrade));
  assert.equal(bundle.parts[0].owned, undefined);
  assert.equal(bundle.parts[1].roll.complete, false);
  const [conflict] = read(shop([...upgrade, word("-3%", 1142, 591)], retry));
  assert.equal(conflict.parts[1].roll.complete, false);
  const [noSign] = read(
    shop(upgrade, [word("SPELL AMPLIFICATION: 2%", 961, 591)]),
  );
  assert.equal(noSign.parts[1].roll.complete, false);
  assert.equal(read(shop(upgrade), "Axe")[0].parts[3].roll.complete, false);
  const clipped = recipe.filter((w) => !w.text.startsWith("BASE"));
  assert.equal(read(shop(clipped))[0].parts[0].roll.complete, false);
});

test("Require a real shop, a complete recipe and at most one rarity at the ingredient position", () => {
  assert.deepEqual(read({ ...shop(recipe), words: [...recipe, total[0]] }), []);
  assert.deepEqual(
    read(shop(recipe.filter((w) => w.text !== "VOID STONE"))),
    [],
  );
  assert.deepEqual(
    read(shop([...recipe, word("RING OF HEALTH", 1044, 841)])),
    [],
  );
  assert.deepEqual(read(shop([...recipe, word("RARE", 1094, 555, 40)])), []);
  assert.deepEqual(read(shop(recipe, [word("OWNED", 1045, 423)])), []);
});

test("Repeated ingredients count separately, including attached penalties", () => {
  const words = [
    word("MOON SHARD", 1010, 167),
    word("HYPERSTONE", 1044, 401),
    word("SCURRY", 960, 470),
    word("BUFF DURATION: +3", 961, 502),
    word("LEGENDARY", 1056, 555, 114),
    word("DAMAGE: -10", 961, 589),
    word("HYPERSTONE", 1044, 659),
  ];
  const [bundle] = read(shop(words));
  assert.equal(bundle.parts.length, 2);
  assert.equal(bundle.parts[0].roll.curse, "attached");
  assert.equal(
    bundle.parts[0].roll.effect,
    "Scurry · Buff duration +3 / Damage -10",
  );
  assert.equal(bundle.parts[1].roll, undefined);
  assert.deepEqual(read(shop(words.slice(0, -1))), []);
});
