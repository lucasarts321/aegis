import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recognize } from "../src/vision.ts";
import { Stability } from "../src/autofill.ts";

const entries = JSON.parse(
  readFileSync(new URL("../reference/midway/catalog.json", import.meta.url)),
).map((e) => ({ ...e, collection: "midway" }));
const word = (text, x, y, w = text.length * 10, h = 14) => ({
  text,
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
});
// The first OCR pass missed the small 7% in the middle cost. The title
// and body are separate from the red strip on the bottom of each card.
function sample() {
  return {
    width: 3440,
    height: 1440,
    words: [
      word("CRUMPY", 1089, 430),
      word("Choose your reward!", 1090, 470),
      word("OLD PEBBLE", 1512, 556),
      word("SNOWBALL FROM COBALT", 1935, 556),
      word("RARE SOUVENIR AUGMENT", 2357, 555),
      word("10% more physical damage.", 1935, 653),
      word("LOSE 6 INTELLIGENCE.", 1512, 957),
      word("LOSE", 1863, 957, 38),
      word("MAX", 1933, 957, 36),
      word("HEALTH.", 1991, 957, 69),
      word("AGILITY:", 2347, 957, 67),
      word("-3", 2392, 958, 15),
    ],
    componentWords: [
      word("LOSE", 1863, 957, 38),
      word("7%", 1898, 957, 23),
      word("MAX HEALTH.", 1970, 957),
    ],
  };
}
const read = (scan) => recognize(scan, entries, "Dawnbreaker");
test("Crumpy's mixed reward reads the three actual penalties and still needs two matching scans", () => {
  const a = read(sample());
  assert.equal(a.round, "souvenir");
  assert.equal(a.reliable, true);
  assert.deepEqual(a.warnings, []);
  assert.deepEqual(
    a.offers.map((o) => [o.name, o.effect]),
    [
      ["Old Pebble", "Intelligence -6"],
      ["Snowball from Cobalt", "Max health -7%"],
      ["Rare souvenir augment", "Agility -3"],
    ],
  );
  const gate = new Stability();
  assert.equal(gate.step(a), "confirming");
  const changed = sample();
  changed.componentWords[1].text = "8%";
  assert.equal(gate.step(read(changed)), "confirming");
  assert.equal(gate.step(read(changed)), "apply");
});
test("Crumpy rejects partial, conflicting, unanchored and unsigned data", () => {
  for (const f of [
    (s) => (s.componentWords = []),
    (s) => (s.componentWords[1].text = "7"),
    (s) => (s.componentWords[1].text = "?%"),
    (s) => (s.componentWords[1].y = 640),
    (s) => s.words.push(word("8%", 1898, 957)),
    (s) => (s.words.at(-1).text = "3"),
    (s) => (s.words.at(-1).text = "+3"),
    (s) => (s.words[4].text = "COMMON SOUVENIR AUGMENT"),
    (s) => (s.words[4].x -= 190),
  ]) {
    const s = sample();
    f(s);
    const result = read(s);
    assert.equal(result.reliable, false, String(f));
    assert.notEqual(new Stability().step(result), "confirming");
  }
});
test("A centered, scaled layout with a moved legendary choice still links each cost to its own card", () => {
  const s = sample();
  s.words[4].text = "LEGENDARY SOUVENIR AUGMENT";
  s.words[4].x -= 845;
  s.words[2].x += 845;
  for (const w of [...s.words, ...s.componentWords]) {
    w.x = 960 + (w.x - 1720) * 0.75;
    w.y *= 0.75;
    w.w *= 0.75;
    w.h *= 0.75;
  }
  s.height = 1080;
  s.width = 1920;
  const r = read(s);
  assert.equal(r.reliable, true);
  assert.equal(r.offers[0].id, "midway/upgrade/random_legendary");
  assert.equal(r.offers[0].effect, "Intelligence -6");
  assert.equal(r.offers[2].name, "Old Pebble");
  assert.equal(r.offers[2].effect, "Agility -3");
});
test("One misread title cannot hide the costs of the other rewards", () => {
  const broken = (description) => {
    const s = sample();
    s.words[2] = word("OLD PEBBIE", 1512, 556);
    if (description) s.words.push(word(description, 1512, 653));
    return read(s);
  };
  const pebble = entries.find((e) => e.name === "Old Pebble");
  // The card's own description settles the title.
  const sure = broken(pebble.description);
  assert.equal(sure.reliable, true);
  assert.equal(sure.offers.length, 3);
  assert(sure.offers.every((o) => o.effect));
  // Without it the screen stays in review, with every cost still shown.
  const doubt = broken();
  assert.equal(doubt.reliable, false);
  assert.deepEqual(
    doubt.offers.map((o) => o.effect),
    ["Intelligence -6", "Max health -7%", "Agility -3"],
  );
});
