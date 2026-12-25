import test from "node:test";
import assert from "node:assert/strict";
import { readRescue } from "../src/rescue-read.ts";

const word = (text, x, y, h = 17, w = text.length * 9) => ({
  text,
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
});
const board = (npc) => ({
  width: 3440,
  height: 1440,
  preview: "",
  words: [
    word(npc, 1208, 475, 30),
    word("Thanks for saving me!", 1208, 515, 20),
  ],
});
function tubby() {
  const scan = board("TUBBY");
  scan.words.push(
    word("GROW", 1539, 619),
    word("AUGMENT", 1628, 618),
    word("Gain Max HP but lose 15", 1594, 653),
    word("Movement Speed", 1594, 683),
    word("SHRINKAUGMENT", 1935, 619),
    word("Gain 65 Movement Speed", 1935, 653),
    word("but lose Max HP", 1935, 683),
    word("TAKE THE GOLD", 2276, 602),
    word("Receive 500 gold.", 2276, 636),
  );
  scan.componentWords = [
    word("Gain 25% Max HP but lose 15", 1594, 653),
    word("Movement Speed", 1594, 682),
    word("Gain 65 Movement Speed", 1935, 653),
    word("but lose 10% Max HP", 1935, 682),
  ];
  return scan;
}
test("Tubby reads both signed tradeoffs and the gold value from separate cards", () => {
  const scan = tubby();
  assert.deepEqual(readRescue(scan), {
    npc: "Tubby",
    reliable: true,
    choices: [
      { name: "Grow Augment", effect: "+25% max HP / -15 movement speed" },
      { name: "Shrink Augment", effect: "+65 movement speed / -10% max HP" },
      { name: "Take the Gold", effect: "+500 gold" },
    ],
  });
  scan.componentWords[0].text = "Gain 30 % Max HP but lose 15";
  scan.words.at(-1).text = "Receive 375 gold.";
  assert.equal(
    readRescue(scan).choices[0].effect,
    "+30% max HP / -15 movement speed",
  );
  assert.equal(readRescue(scan).choices[2].effect, "+375 gold");
});
test("Missing, conflicting, unsigned, or misplaced text withholds automatic rescue advice", () => {
  for (const change of [
    (s) => delete s.componentWords,
    (s) => (s.words[4].text = "Gain 35% Max HP but lose 15"),
    (s) => (s.componentWords[0].text = "Gain 25 Max HP but lose 15"),
    (s) => (s.componentWords[3].text = "but gain 10% Max HP"),
    (s) => (s.componentWords[0].x += 341),
    (s) => (s.words.at(-1).text = "Receive gold."),
    (s) => (s.words.at(-1).y += 90),
    (s) => (s.words[6].text = "GROW AUGMENT"),
  ]) {
    const scan = tubby();
    change(scan);
    assert.equal(readRescue(scan)?.reliable, false, String(change));
  }
});
test("Only a centered rescue header activates the reader at either aspect ratio", () => {
  const scan = tubby();
  scan.width = 1920;
  scan.height = 1080;
  for (const w of [...scan.words, ...scan.componentWords]) {
    w.x = 960 + (w.x - 1720) * 0.75;
    w.y *= 0.75;
    w.h *= 0.75;
    w.w *= 0.75;
  }
  assert.equal(readRescue(scan)?.reliable, true);
  scan.words[0].text = "CRUMPY";
  assert.equal(readRescue(scan), undefined);
  scan.words[0].text = "TUBBY";
  scan.words[1].text = "Choose your reward!";
  assert.equal(readRescue(scan), undefined);
});
test("Pogo requires the two cleansers and one-rarity upgrade explicitly", () => {
  const s = board("POGO");
  s.words.push(
    word("RANDOM AUGMENT", 1594, 601),
    word("Receive a random augment of", 1594, 636),
    word("a random rarity.", 1594, 666),
    word("AUGMENT UPGRADER", 1935, 599),
    word("Receive a tool that lets you", 1935, 634),
    word("upgrade an augment by 1", 1935, 666),
    word("rarity.", 1935, 696),
    word("2 AUGMENT CLEANSERS", 2276, 601),
    word("Receive tools that cleanse", 2276, 636),
    word("Eldritch curses from an", 2276, 666),
    word("augment.", 2276, 696),
  );
  assert.deepEqual(readRescue(s), {
    npc: "Pogo",
    reliable: true,
    choices: [
      { name: "Random Augment", effect: "Random augment and rarity" },
      { name: "Augment Upgrader", effect: "+1 rarity" },
      { name: "2 Augment Cleansers", effect: "2 Eldritch cleanses" },
    ],
  });
  s.words[9].text = "AUGMENT CLEANSERS";
  assert.equal(readRescue(s).reliable, false);
  s.words[9].text = "2 AUGMENT CLEANSERS";
  s.words[7].text = "upgrade an augment by 2";
  assert.equal(readRescue(s).reliable, false);
});
