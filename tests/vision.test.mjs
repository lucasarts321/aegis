import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recognize } from "../src/vision.ts";
const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync(
      new URL("../reference/" + collection + "/catalog.json", import.meta.url),
      "utf8",
    ),
  ).map((r) => ({ ...r, collection })),
);

// Synthetic Windows OCR word boxes at 1080p, including gold and reroll decoys.
const label = (text, x, y, h = 17) => ({ text, x, y, h, w: text.length * 11 });
const shop = [
  label("PIPE", 417, 131),
  label("OF", 473, 131),
  label("INSIGHT", 510, 131),
  label("TOTAL:", 424, 248),
  label("3868", 527, 248),
  label("FORCE", 734, 131),
  label("STAFF", 816, 131),
  label("TOTAL:", 726, 248),
  label("1782", 830, 248),
  label("Re-roll", 864, 824),
  label("Shop", 942, 824),
  label("150", 1020, 824),
  label("MOON", 1035, 131),
  label("SHARD", 1110, 131),
  label("TOTAL:", 1028, 248),
  label("3240", 1131, 248),
  label("Augments", 1359, 156),
  label("LIMITED", 1301, 278),
  label("TIME", 1394, 278),
  label("OFFER", 1453, 278),
  label("Cloak", 1390, 388),
  label("927", 1390, 433),
  label("LIVES", 1383, 533),
  label("+1", 1394, 610),
  label("680", 1390, 632),
  label("Gold", 1767, 1008),
  label("2756", 1823, 1008),
];
const relics = [
  label("Choose your free souvenir!", 727, 189, 26),
  label("WARPED", 565, 415),
  label("SAW", 663, 415),
  label("FISHING", 884, 415),
  label("POLE", 979, 415),
  label("GORGON’S", 1190, 415),
  label("GEM", 1304, 415),
  label("Launch a second Chakram", 535, 457, 13),
  label("Create a mana barrier", 1188, 457, 13),
];
const read = (words, hero = "Timbersaw", scale = 1) =>
  recognize(
    {
      width: 1920 * scale,
      height: 1080 * scale,
      preview: "",
      words: words.map(({ text, x, y, w, h }) => ({
        text,
        x: x * scale,
        y: y * scale,
        w: w * scale,
        h: h * scale,
      })),
    },
    entries,
    hero,
  );
const change = (words, from, to) =>
  words.map((w) => (w.text === from ? { ...w, text: to } : w));
test("Recognizes full purchases, limited offer and life, ignoring balance, reroll and components", () => {
  for (const scale of [0.6667, 1, 1.3333, 2]) {
    const words = change(
      [...shop, label("440", 494, 311), label("20%", 962, 302)],
      "3868",
      "3,868",
    );
    const result = read(words.reverse(), "Timbersaw", scale);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.round, "shop");
    assert.equal(result.reliable, true);
    assert.deepEqual(
      result.offers.map((o) => [o.id, o.price]),
      [
        ["midway/item/pipe", 3868],
        ["midway/item/force_staff", 1782],
        ["midway/item/moon_shard", 3240],
        ["midway/item/cloak", 927],
        ["midway/item/dark_carnival_life_pickup", 680],
      ],
    );
  }
});
test("Rejects ambiguous discounts, missing/garbled digits and unmatched totals", () => {
  for (const words of [
    [...shop, label("1120", 1310, 433)],
    change(shop, "927", "9Z7"),
    change(shop, "927", "9,27"),
    change(shop, "927", "27%"),
    change(shop, "927", "-927"),
  ]) {
    const result = read(words);
    assert(!result.reliable);
    assert(result.warnings.length > 0);
    assert.equal(
      result.offers.find((o) => o.name === "Cloak")?.price,
      undefined,
    );
  }
  const obscured = read(
    change([...shop, label("440", 494, 311)], "3868", "38B8"),
  );
  assert(!obscured.reliable);
  assert.equal(
    obscured.offers.find((o) => o.name === "Pipe of Insight")?.price,
    undefined,
  );
  assert(!read(shop.filter((w) => w.text !== "SHARD")).reliable);
  assert(!read(shop.filter((w) => w.text !== "TOTAL:")).reliable);
  assert(!read(shop.filter((w) => w.text !== "1782")).reliable);
  assert(!read([...shop, label("Cloak", 1410, 341)]).reliable);
  assert(!read([...shop, label("TOTAL: 1000", 124, 331)]).reliable);
});
test("Exact souvenir choice layout is distinct from owned souvenirs and narrative text", () => {
  const result = read(relics);
  assert.equal(result.round, "souvenir");
  assert.deepEqual(result.warnings, []);
  assert(result.reliable);
  assert.deepEqual(
    result.offers.map((o) => o.name),
    ["Warped Saw", "Fishing Pole", "Gorgon's Gem"],
  );
  assert(result.offers.every((o) => o.price === undefined));
  assert(!read(relics, "Axe").reliable);
  assert(!read(relics.filter((w) => w.text !== "SAW")).reliable);
  assert(!read([...relics, label("Old Pebble", 510, 735)]).reliable);
  assert(
    !read(relics.map((w) => (w.text === "SAW" ? { ...w, y: 614 } : w)))
      .reliable,
  );
});
test("Door Prize prompt at the left of three souvenir cards", () => {
  const words = [
    label("CRUMPY", 443, 301, 26),
    label("Choose your free souvenir!", 345, 334, 17),
    ...relics.slice(1).map((w) => ({ ...w, x: w.x + 160 })),
  ];
  const door = read(words);
  assert.equal(door.round, "souvenir");
  assert.equal(door.offers.length, 3);
  // The pictured header alone no longer certifies missing costs.
  assert(!door.reliable);
  assert.match(door.warnings.join(" "), /costs/);
  assert(
    !read(change(words, "Choose your free souvenir!", "Choose your reward!"))
      .offers.length,
  );
});
test("HUD, contradictory or absent stage headings never trigger automatic recognition", () => {
  for (const words of [
    [],
    shop.slice(0, 5),
    [...relics, ...shop],
    change(relics, "Choose your free souvenir!", "Souvenirs"),
    change(relics, "Choose your free souvenir!", "Choose your reward!"),
    [
      label("Shop", 524, 1021),
      label("Gold", 530, 1050),
      label("1840", 604, 1050),
    ],
  ]) {
    const result = read(words);
    assert(!result.reliable);
    assert(!result.offers.length);
  }
});
test("Spelling corrections are suggestions awaiting confirmation", () => {
  const result = read(change(relics, "WARPED", "WARPEO"));
  assert.equal(result.offers[0].name, "Warped Saw");
  assert(result.offers[0].confidence < 0.9);
  assert(!result.reliable);
});
test("Paid souvenirs stay in the shop and max lives never become a purchase", () => {
  const result = read([
    ...change(shop, "Cloak", "Fishing Pole"),
    label("At Max Lives", 1335, 657),
  ]);
  assert.equal(result.round, "shop");
  assert.equal(result.offers.find((o) => o.name === "Fishing Pole").price, 927);
  assert(result.offers.every((o) => o.name !== "Extra life"));
});
