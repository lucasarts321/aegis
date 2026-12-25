import test from "node:test";
import assert from "node:assert/strict";
import { unfamiliarEncounter } from "../src/unfamiliar.ts";
import { readRescue } from "../src/rescue-read.ts";

const word = (text, x, y, h = 18, w = text.length * 10) => ({
  text,
  x: 1720 + x - w / 2,
  y: y - h / 2,
  w,
  h,
});
const panel = (count = 3) => {
  const h = -170.5 * count;
  return {
    width: 3440,
    height: 1440,
    words: [
      word("PENNY", h, 476, 31),
      word("Here's a prize for you!", h, 515, 20),
      ...Array.from({ length: count }, (_, i) => {
        const x = 215 + (i - (count - 1) / 2) * 341;
        return i === count - 1
          ? [word("LEAVE", x, 600)]
          : [
              word(["COIN TOSS", "SPIN", "JACKPOT"][i], x, 600),
              word(i === 1 ? "1,200" : "Gain a random prize", x, 636),
            ];
      }).flat(),
    ],
  };
};
test("Unfamiliar two, three and four-card dialogs request review without creating an offer", () => {
  for (const n of [2, 3, 4]) {
    const scan = panel(n),
      copy = structuredClone(scan);
    assert.equal(readRescue(scan), undefined);
    assert.equal(unfamiliarEncounter(scan), true);
    assert.deepEqual(scan, copy);
    const scaled = {
      width: 1920,
      height: 1080,
      words: scan.words.map((b) => ({
        text: b.text,
        x: 960 + (b.x - 1720) * 0.75,
        y: b.y * 0.75,
        w: b.w * 0.75,
        h: b.h * 0.75,
      })),
    };
    assert.equal(unfamiliarEncounter(scaled), true);
  }
});

test("A lone reward phrase, a shifted chat transcript or a missing card cannot trigger review", () => {
  const scan = panel();
  for (const words of [
    [],
    scan.words.slice(0, 2),
    scan.words.slice(1),
    scan.words.slice(0, -1),
    scan.words.map((w) => ({ ...w, x: w.x - 168 })),
    scan.words.map((w) => ({ ...w, text: w.text.toLowerCase() })),
    [word("Thanks for saving me!", -515, 515), word("REWARD", 215, 600)],
  ])
    assert.equal(unfamiliarEncounter({ ...scan, words }), false);
});

test("An active shop, Crumpy, item selector or socket prompt takes precedence over fading NPC cards", () => {
  for (const extra of [
    word("CRUMPY", -631, 430, 31),
    word("TOTAL:", -663, 347),
    word("Shop", 93, 1190, 23),
    word("CHOOSE AN ITEM", 50, 555),
    word("Choose a socket to apply this augment to", 540, 934),
    word("Choose an augment to duplicate", 540, 935),
  ]) {
    const scan = panel();
    scan.words.push(extra);
    assert.equal(unfamiliarEncounter(scan), false, extra.text);
  }
});
