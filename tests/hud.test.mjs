import test from "node:test";
import assert from "node:assert/strict";
import { HudWatch, readHud, readLoose, readReroll } from "../src/hud.ts";
const hero = { name: "Dawnbreaker", kind: "hero", collection: "midway" };
const word = (text, x, y, w = 20, h = 14) => ({
  text,
  x: 1720 + x - w / 2,
  y: y - h / 2,
  w,
  h,
});
const scan = (words, more = {}) => ({
  width: 3440,
  height: 1440,
  preview: "",
  words,
  ...more,
});
const bar = (...texts) =>
  scan(texts.map((t, i) => word(t, -20 + i * 50, 1188)));
const name = word("DAWNBREAKER", 1314 - 1720, 1234, 120);
const stats = [word("338", -380, 1303), word("50", -380, 1362)];

test("Reroll quotes: free, paid and unreadable", () => {
  assert.deepEqual(readReroll(bar("REROLL", "SHOP", "FREE", "(1)")), {
    cost: 0,
    free: 1,
  });
  assert.deepEqual(readReroll(bar("REROLL", "SHOP", "209")), { cost: 209 });
  assert.equal(readReroll(bar("REROLL", "SHOP", "2O9")), undefined);
  assert.equal(readReroll(bar("REROLL", "SHOP", "9")), undefined);
  assert.equal(readReroll(scan([])), undefined);
});

test("Hero stats are read for my hero, never a selected teammate", () => {
  const own = scan([name], { statWords: stats });
  assert.deepEqual(readHud(own, [hero], "Dawnbreaker"), {
    attackSpeed: 338,
    magicResistance: 50,
  });
  assert.deepEqual(readHud(own, [hero], "Lina"), {});
  assert.deepEqual(
    readHud(scan([], { statWords: stats }), [hero], "Dawnbreaker"),
    {},
  );
});

test("Partial stat reads are dropped", () => {
  const read = (a, m) =>
    readHud(
      scan([name], { statWords: [word(a, -380, 1303), word(m, -380, 1362)] }),
      [hero],
      "Dawnbreaker",
    );
  assert.deepEqual(read("3", "280"), {});
  assert.deepEqual(read("3x8", "5"), {});
});

test("A dark, missing or wrongly sized strip shows no loose items", () => {
  const strip = (width, height, value) => ({
    width,
    height,
    rgba: Buffer.alloc(width * height * 4, value).toString("base64"),
  });
  assert.equal(readLoose(scan([])), undefined);
  assert.deepEqual(readLoose(scan([], { beside: strip(60, 156, 20) })), []);
  assert.equal(readLoose(scan([], { beside: strip(60, 156, 220) })), undefined);
  assert.equal(readLoose(scan([], { beside: strip(50, 156, 20) })), undefined);
});

test("Values need two agreeing reads and a reroll quote expires", () => {
  const w = new HudWatch();
  const quote = { reroll: { cost: 190 }, attackSpeed: 200 };
  assert.deepEqual(w.step(quote), {});
  const stable = w.step(quote);
  assert.deepEqual(stable, quote);
  assert.equal(w.step({ ...quote, attackSpeed: 20 }), stable, "One odd read");
  assert.equal(w.step(quote), stable, "Identity is kept for the renderer");
  for (let i = 0; i < 7; i++) w.step({});
  assert.deepEqual(w.step({}), { attackSpeed: 200 });
  w.reset();
  assert.deepEqual(w.step({}), {});
});
