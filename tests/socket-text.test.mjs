import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { socketText, socketPanel, pendingSocket } from "../src/socket-text.ts";

const catalog = JSON.parse(
  readFileSync("reference/midway/catalog.json", "utf8"),
).map((e) => ({ ...e, collection: "midway" }));
const hero = "Hoodwink";
const w = (text, x, y, width = 10, height = 13) => ({
  text,
  x,
  y,
  w: width,
  h: height,
});
const scan = (words, socketWords = []) => ({
  width: 3440,
  height: 1440,
  preview: "",
  words,
  socketWords,
});
const title = [
  w("BUTTERFLY", 1761, 669, 135, 19),
  w("AUGMENTS", 2118, 738, 94),
  w("Sell", 1664, 932, 29, 16),
  w("Price:", 1700, 933, 49, 15),
];
const a = [
  w("ACORN SHOT", 2129, 772),
  w("COOLDOWN: -12%", 2130, 804),
  w("MANA COST:", 2130, 824),
  w("UNCOMMON", 2223, 857, 104),
];
const b = [
  w("SEED REPEATER", 2129, 895),
  w("ACORN SHOT CHANCE:", 2129, 927),
  w("+9", 2321, 928),
  w("RARE", 2255, 980, 40),
];
const c = [
  w("EED REPEATER", 2139, 1018),
  w("ACORN SHOT CHANCE:", 2129, 1050),
  w("+12%", 2129, 1069),
  w("LEGENDARY", 2218, 1105, 114),
  w("AGILITY:", 2129, 1138),
  w("-12", 2200, 1139),
];
const corrected = [w("SEED REPEATER", 2129, 1018)];
const panel = (words) =>
  socketPanel(scan([...title, ...words], corrected), catalog, hero);
test("An NPC item hover needs a visible item selection dialog at the wider grid offset", () => {
  const words = [...title, ...a, ...b, ...c].map((w) => ({
    ...w,
    x: w.x + 293,
  }));
  assert.equal(socketPanel(scan(words), catalog, hero), undefined);
  const r = socketPanel(
    scan([...words, w("CHOOSEAN", 1659, 551), w("ITEM", 1806, 551)]),
    catalog,
    hero,
  );
  assert.equal(r.host, "Butterfly");
  assert.equal(r.occupied, 3);
});
test("Equipped hover requires a known item name and sell price. Use contrast OCR to resolve a clipped title", () => {
  const r = panel([...a, ...b, ...c]);
  assert.equal(r.host, "Butterfly");
  assert.equal(r.complete, true);
  assert.equal(r.occupied, 3);
  assert.equal(r.empty, 0);
  assert.equal(r.cards[0].complete, false); // missing the second value
  assert.equal(r.cards[1].effect, "Seed Repeater · Acorn Shot chance +9%");
  assert.equal(r.cards[1].curse, "none");
  assert.deepEqual(r.cards[2], {
    slot: -1,
    index: 2,
    tier: "Legendary",
    host: "Butterfly",
    effect: "Seed Repeater · Acorn Shot chance +12% / Agility -12",
    curse: "attached",
    complete: true,
  });
  for (const words of [
    title.slice(0, 2),
    title.slice(1),
    [w("BAD", 1761, 669), ...title.slice(1)],
  ]) {
    assert.deepEqual(
      socketText(scan([...words, ...a, ...b, ...c]), catalog, hero),
      [],
    );
  }
});
test("Blocked or contradictory lines cannot authorize tools", () => {
  for (const extra of [
    [w("+14%", 2129, 1069)],
    [w("-30", 2200, 1139)],
    [w("SCURRY", 2129, 895)],
  ]) {
    const r = socketText(
      scan([...title, ...a, ...b, ...c], [...corrected, ...extra]),
      catalog,
      hero,
    );
    assert.equal(r[extra[0].text === "SCURRY" ? 1 : 2].complete, false);
  }
  const altered = panel([
    ...a,
    ...b,
    ...c.map((t) => (t.text === "+12%" ? { ...t, text: "+99%" } : t)),
  ]);
  assert.equal(altered.cards[2].complete, false);
  assert.equal(
    panel([...a, ...b, ...c.slice(0, -2)]).cards[2].curse,
    "unknown",
  );
});
test("An Eldritch-only penalty is different from an attachment. Empty slots retain their indices.", () => {
  const r = panel([
    w("EMPTY", 2241, 797, 68),
    w("HEALTH: -30", 2129, 890),
    w("ELDRITCH", 2235, 948, 80),
    w("EMPTY", 2241, 1011, 68),
  ]);
  assert.equal(r.occupied, 1);
  assert.equal(r.empty, 2);
  assert.equal(r.cards[0].index, 1);
  assert.equal(r.cards[0].curse, "full");
  assert.equal(r.cards[0].effect, "Eldritch · Health -30");
});
const pending = [
  w("SEED REPEATER", 2101, 761),
  w("ACORN SHOT CHANCE: +12", 2100, 794),
  w("LEGENDARY", 2193, 847, 114),
  w("AGILITY: -12", 2100, 880),
  w("Choose", 2062, 925, 65),
  w("a socket to apply this augment to", 2138, 930),
];
test("A placement prompt is loose, even if the effect is complete and signed", () => {
  const s = scan(pending);
  assert.deepEqual(socketText(s, catalog, hero), []);
  const p = pendingSocket(s, catalog, hero);
  assert.equal(p.complete, true);
  assert.equal(p.slot, -1);
  assert.equal(p.index, -1);
  assert.equal(p.host, undefined);
  assert.equal(
    p.effect,
    "Seed Repeater · Acorn Shot chance +12% / Agility -12",
  );
  assert.equal(p.curse, "attached");
  assert.equal(
    pendingSocket(scan(pending.slice(0, -1)), catalog, hero),
    undefined,
  );
  assert.equal(pendingSocket(s, catalog, "Axe").complete, false);
});
test("Tool modal requires a matching header, signed attachment and exact grid pointer", () => {
  const head = [
    w("Choose", 2099, 920),
    w("an Eldritch augment to cleanse", 2175, 924),
  ];
  const pop = [
    w("SEED REPEATER", 2077, 765),
    w("ACORN SHOT CHANCE: +12%", 2077, 797),
    w("LEGENDARY", 2206, 851, 114),
    w("AGILITY: -12", 2077, 884),
  ];
  const out = socketText(scan(head, pop), catalog, hero);
  assert.equal(out.length, 1);
  assert.equal(out[0].index, 2);
  assert.equal(out[0].slot, 1);
  assert.equal(out[0].curse, "attached");
  assert.equal(out[0].complete, true);
  assert.equal(pendingSocket(scan(head, pop), catalog, hero), undefined);
  assert.deepEqual(socketText(scan(head, pop.slice(0, -1)), catalog, hero), []);
  assert.deepEqual(
    socketText(
      scan(
        head,
        pop.map((x) => ({ ...x, x: x.x + 18 })),
      ),
      catalog,
      hero,
    ),
    [],
  );
});
test("Aspect changes preserve centered geometry. A shop heading alone never creates a host", () => {
  const adapt = (words) =>
    words.map(({ x, y, w, h, ...rest }) => ({
      ...rest,
      x: (x - 1720) * 0.75 + 960,
      y: y * 0.75,
      w: w * 0.75,
      h: h * 0.75,
    }));
  const data = {
    width: 1920,
    height: 1080,
    words: adapt([...title, ...a, ...b, ...c]),
    socketWords: adapt(corrected),
  };
  assert.equal(socketText(data, catalog, hero)[2].curse, "attached");
  assert.deepEqual(
    socketText(
      scan([w("AUGMENTS", 2240, 175), ...a, ...b, ...c]),
      catalog,
      hero,
    ),
    [],
  );
});
