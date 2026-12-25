import test from "node:test";
import assert from "node:assert/strict";
import { readRescue } from "../src/rescue-read.ts";
import { rescueAdvice } from "../src/rescue-advice.ts";
const entries = ["Seed Repeater", "Gatling Core"].map((name) => ({
  kind: "souvenir",
  name,
}));
const input = {
  hero: "Hoodwink",
  context: {},
  gear: [],
  inventory: [],
  opener: entries[0],
};
const word = (text, x, y) => ({
  text,
  x: 1720 + x - 40,
  y: y - 10,
  w: 80,
  h: 20,
});
function board(names, heading = "Choose your reward!", small = false) {
  const step = small ? 341 : 422,
    left = (-step * names.length) / 2;
  return {
    width: 3440,
    height: 1440,
    words: [
      word("CRUMPY", left, small ? 475 : 430),
      word(heading, left, small ? 515 : 469),
      ...names.map((t, i) =>
        word(t, 215 + (i - (names.length - 1) / 2) * step, small ? 601 : 556),
      ),
    ],
  };
}
const swap = "TRADE YOUR SEED REPEATER FOR GATLING CORE";
test("Crumpy trade protection requires both exact catalog terms and the current opener", () => {
  const s = board([swap, "Leave"]);
  const b = readRescue(s, entries);
  assert.equal(b.npc, "Crumpy");
  assert.equal(b.reliable, true);
  assert.equal(b.choices[0].from, "Seed Repeater");
  assert.equal(b.choices[0].to, "Gatling Core");
  assert.equal(rescueAdvice(b, input).pick, "Leave");
  assert.equal(
    rescueAdvice(b, { ...input, opener: entries[1] }).pick,
    undefined,
  );
  for (const board of [
    readRescue(s),
    readRescue(s, entries.slice(1)),
    readRescue(
      { ...s, words: [...s.words, word("Lose 6 strength", 4, 955)] },
      entries,
    ),
  ]) {
    assert.equal(board.reliable, false);
    assert.equal(rescueAdvice(board, input).pick, undefined);
  }
});
test("Explicit random souvenir differs from an unknown augment roll", () => {
  const name = "Receive a random souvenir";
  for (const small of [true, false]) {
    const b = readRescue(board([name, "Leave"], undefined, small), entries);
    assert.equal(b.reliable, true);
    assert.equal(b.choices[0].key, "random_souvenir");
    assert.equal(rescueAdvice(b, input).pick, "Leave");
  }
  const partial = readRescue(board([name, "Unreadable", "Leave"]), entries);
  assert.equal(partial.reliable, false);
  assert.equal(rescueAdvice(partial, input).pick, undefined);
  const wrong = board([name, "Leave"]);
  wrong.words[0].text = "Ditto";
  assert.equal(readRescue(wrong, entries), undefined);
  assert.equal(
    readRescue(board([name, "Leave"], "Choose your free souvenir!"), entries),
    undefined,
  );
});
test("Five replay layouts remain exclusively on the standard Crumpy reader", () => {
  for (const names of [
    ["WRNERO'S KATANA", "SEED REPEATER", "GATLING CORE"],
    ["AXE", "GLEAMING HAMMER", "GUMMYVITAMIN"],
    ["SIDE GUNNER", "SLYRAK'S HEART", "RARE SOUVENIR AUGMENT"],
    ["BANDIT'S NET", "UNICYCLE", "LEGENDARY SOUVENIR AUGMENT"],
    ["OLD PEBBLE", "SNOWBALL FROM COBALT", "RARE SOUVENIRAUGMENT"],
  ]) {
    const s = board(
      names,
      names[2].endsWith("AUGMENT")
        ? "Choose your reward!"
        : "Choose your free souvenir!",
    );
    s.words.push(word("Receive a random souvenir", 637, 591));
    assert.equal(readRescue(s, entries), undefined);
  }
});
