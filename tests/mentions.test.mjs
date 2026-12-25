import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mentionFinder } from "../src/mentions.ts";
const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(readFileSync(`reference/${collection}/catalog.json`, "utf8")).map(
    (e) => ({ ...e, collection }),
  ),
);
const find = mentionFinder(entries);
const names = (text) => find(text).map((e) => e.name);
test("a combined item does not also list its parts", () => {
  // The final items of a real Venomancer win. It used to show eight.
  const list = [
    "Point Booster",
    "Glimmer Cape",
    "Eul's Scepter of Divinity",
    "Kaya and Sange",
    "Shiva's Guard",
    "Guardian Greaves",
  ];
  assert.deepEqual(
    names("Level 27. 363 gold left. Observed build · " + list.join(", ") + "."),
    list,
  );
  assert.deepEqual(names("Trickster Cloak"), ["Trickster Cloak"]);
});
test("a separate copy of a part still shows", () => {
  assert.deepEqual(names("Kaya and Sange, Sange, Kaya."), [
    "Kaya and Sange",
    "Sange",
    "Kaya",
  ]);
  assert.deepEqual(names("Sange, Kaya and Sange"), ["Sange", "Kaya and Sange"]);
});
test("notes typed by hand still match, once each", () => {
  assert.deepEqual(names("Bloodstone and Pipe. Later Pipe of Insight."), [
    "Bloodstone",
    "Pipe of Insight",
  ]);
});
