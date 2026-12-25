import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { recognize } from "../src/vision.ts";

const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync(
      new URL("../reference/" + collection + "/catalog.json", import.meta.url),
    ),
  ).map((e) => ({ ...e, collection })),
);

// Normalized positions of the 611-high shop panel. Component and roll
// labels are left-aligned. The adjacent item's text must stay separate.
const word = (text, x, y, w = text.length * 4) => ({
  text,
  x,
  y: y - 3.5,
  w,
  h: 7,
});
function read(extra, hero = "Hoodwink", firstTitle = "PIPE OF INSIGHT") {
  const words = [
    word("SHOP", 425, 40),
    word("AUGMENTS", 970, 74),
    ...[firstTitle, "FORCE STAFF", "MOON SHARD"].flatMap((s, i) => {
      const x = 473 + 171 * i;
      return [
        word(s, x - 22, 75),
        word("TOTAL:", x - 35, 147),
        word("2,450", x + 1, 147),
      ];
    }),
    word("WIZARD HAT", 443, 173),
    word("250", 445, 184),
    word("CHAINMAIL", 614, 173),
    word("500", 616, 184),
    ...extra,
  ];
  return recognize(
    { width: 1460, height: 611, preview: "", words },
    entries,
    hero,
  ).offers;
}
const eldritch = word("ELDRITCH", 456, 238);
const penalty = [
  word("ALL", 408, 213),
  word("STATS:", 422, 213),
  word("−2", 445, 213),
];

test("Only the main card or standalone augment has a pin", () => {
  const offers = read([
    word("ACORN SHOT", 953, 96),
    word("BOUNCE COUNT: +3", 921, 110),
    word("1,584", 973, 148),
    word("WRAITH BAND", 968, 219),
    word("394", 990, 245),
    word("680", 980, 471),
  ]);
  const find = (name) => offers.find((o) => o.name === name);
  assert.equal(find("Wizard Hat").parent, "Pipe of Insight");
  assert.equal(find("Chainmail").parent, "Force Staff");
  assert.equal(find("Pipe of Insight").parent, undefined);
  assert.equal(find("Wraith Band").pinnable, false);
  assert.equal(offers.find((o) => o.price === 680).pinnable, false);
  assert.notEqual(find("Acorn Shot").pinnable, false);
  assert.equal(find("Acorn Shot").parent, undefined);
  const hidden = read([], "Hoodwink", "UNREADABLE");
  assert.equal(hidden.find((o) => o.name === "Wizard Hat").pinnable, false);
  assert.equal(
    hidden.find((o) => o.name === "Chainmail").parent,
    "Force Staff",
  );
});

test("Visible Eldritch penalty belongs to its component only, preserving prices and IDs", () => {
  const before = read([]);
  const during = read([...penalty, eldritch]);
  assert.deepEqual(
    during.filter((o) => o.effect).map((o) => [o.name, o.price, o.effect]),
    [["Wizard Hat", 250, "All stats -2"]],
  );
  assert.deepEqual(
    during.map(({ effect, ...o }) => o),
    before,
  );
  assert.deepEqual(read([]), before);
});

test("Ignore unsigned, partial, conflicting and neighboring Eldritch lines", () => {
  for (const words of [
    penalty,
    [...penalty, word("ELDRITCH", 627, 238)],
    [word("DAMAGE: 5", 408, 213), eldritch],
    [word("DAMAGE: +5", 408, 213), eldritch],
    [word("DAMAGE:", 408, 213), eldritch],
    [word("HEALTH: -30", 408, 213), word("+60", 468, 213), eldritch],
    [word("UNKNOWN", 408, 202), ...penalty, eldritch],
  ])
    assert.deepEqual(read(words), read([]));
});

test("A printed ability roll is scoped to the selected hero for all 31 heroes", () => {
  const abilities = entries.filter(
    (e) => e.collection === "midway" && e.kind === "ability",
  );
  const heroes = new Set(abilities.map((e) => e.hero));
  assert.equal(heroes.size, 31);
  const card = (a) => [
    word(a.name, 408, 202, 48),
    word("COOLDOWN: -10%", 408, 215),
  ];
  for (const hero of heroes) {
    const ability = abilities.find(
      (e) =>
        e.hero === hero &&
        !entries.some((r) => r.kind === "souvenir" && r.name === e.name),
    );
    const attached = read(card(ability), hero).filter((o) => o.effect);
    assert.deepEqual(
      attached.map((o) => [o.name, o.effect]),
      [["Wizard Hat", ability.name + " · Cooldown -10%"]],
      hero,
    );
    assert.deepEqual(read(card(ability), ""), read([], ""));
  }
});
