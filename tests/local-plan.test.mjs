import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../src/shop.ts";
import { shopPlan } from "../src/shop-plan.ts";
import { eid } from "../src/context.ts";
import { itemLift, itemPoints, offerLift } from "../src/item-lift.ts";
import { loadCatalog } from "../scripts/plans/catalog.mjs";
import { loadBook } from "../scripts/plans/shops.mjs";

const catalog = loadCatalog(),
  book = loadBook();
const find = (name, hero) =>
  catalog.find(
    (e) => e.name === name && e.kind !== "hero" && (!e.hero || e.hero === hero),
  );
function shop({ hero, opener, gear, open, offers, gold, lives, stage, kept }) {
  const active = gear.map((n) => find(n));
  const input = {
    builds: [],
    book,
    catalog,
    hero,
    round: "shop",
    goldKnown: true,
    kept,
    gold,
    lives,
    livesKnown: true,
    context: { stage, opener: eid(find(opener, hero)) },
    owned: [...active, find(opener, hero)],
    positions: Object.fromEntries(active.map((e, i) => ["slot" + i, eid(e)])),
    augments: [],
    inventory: active.map((e, i) => ({
      host: eid(e),
      slot: "slot" + i,
      name: e.name,
      colors: Array(2).fill("blue"),
      redRims: [false, false],
      occupied: 2 - open[i],
      empty: open[i],
      bindings: [],
    })),
    offers: offers.map(([name, cost, effect]) => ({
      entry: find(name, hero),
      cost,
      effect,
    })),
  };
  const result = plan(input);
  return shopPlan({
    result,
    gold,
    lives,
    context: input.context,
    owned: input.owned,
    positions: input.positions,
    inventory: input.inventory,
    opener,
  });
}
const names = (p, kind) =>
  p.steps.filter((s) => s.kind === kind).map((s) => s.name);
const hood = {
  hero: "Hoodwink",
  opener: "Seed Repeater",
  gear: ["Power Treads", "Dragon Lance"],
  lives: 2,
  stage: "wave",
};

test("Before a boss, gold is held and the pin goes to a nearly affordable Eul's", () => {
  const p = shop({
    ...hood,
    stage: "boss",
    gold: 2299,
    open: [1, 1],
    offers: [
      ["Eul's Scepter of Divinity", 3051],
      ["Acorn Shot", 1584, "Bounce count +3"],
      ["Wind Lace", 176],
    ],
  });
  assert.match(names(p, "pin").join(), /Eul's/);
  assert.ok(!names(p, "buy").includes("Acorn Shot"));
  assert.ok(p.remaining >= 2000);
});

test("A pinned augment for the build is not given up for Eul's", () => {
  const acorn = "midway/ability/hoodwink_acorn_shot";
  const at = (gold, kept) =>
    shop({
      ...hood,
      stage: "boss",
      gold,
      open: [1, 1],
      kept,
      offers: [
        ["Eul's Scepter of Divinity", 3051],
        ["Acorn Shot", 1584, "Bounce count +3"],
        ["Wind Lace", 176],
      ],
    });
  // In reach: buy it. The next shop would no longer have it.
  assert.ok(names(at(2299, [acorn]), "buy").includes("Acorn Shot"));
  // Out of reach: the pin stays where it is.
  assert.match(names(at(1500, [acorn]), "pin").join(), /Acorn Shot/);
  // With enough for Eul's, Eul's still comes first.
  assert.ok(
    names(at(3100, [acorn]), "buy")
      .join()
      .includes("Eul's"),
  );
});

test("A second revive does not put Eul's out of reach", () => {
  const p = shop({
    hero: "Spirit Breaker",
    opener: "Heavy Dice",
    gear: ["Phase Boots"],
    open: [0],
    gold: 1382,
    lives: 0,
    stage: "wave",
    offers: [
      ["Extra life", 680],
      ["Eul's Scepter of Divinity", 1900],
    ],
  });
  assert.equal(p.remaining, 702);
});

test("An augment names a host with a free socket", () => {
  const p = shop({
    ...hood,
    gold: 1700,
    open: [0, 1],
    offers: [["Acorn Shot", 990, "Bonus damage +90 / Base damage +10%"]],
  });
  const step = p.steps.find((s) => s.name === "Acorn Shot");
  assert.match(step.socket, /^Dragon Lance/);
});

test("No augment is bought when every socket is taken", () => {
  const p = shop({
    ...hood,
    gold: 1700,
    open: [0, 0],
    offers: [["Acorn Shot", 990, "Bonus damage +90 / Base damage +10%"]],
  });
  assert.ok(!names(p, "buy").includes("Acorn Shot"));
});

test("Extra levels on the first souvenir's ability are not treated as filler", () => {
  const p = shop({
    ...hood,
    gold: 1700,
    open: [1, 1],
    offers: [["Acorn Shot", 990, "Additional levels +1"]],
  });
  assert.ok(names(p, "buy").includes("Acorn Shot"));
});

test("An augment with a losing record does not take the last socket", () => {
  const p = shop({
    ...hood,
    gold: 3000,
    open: [0, 1],
    offers: [["Sharpshooter", 990, "Cooldown -15% / Mana cost -10%"]],
  });
  assert.ok(!names(p, "buy").includes("Sharpshooter"));
});

test("Spare lives are bought one at a time while more shops follow", () => {
  const at = (gold, lives, stage) =>
    shop({
      ...hood,
      gold,
      lives,
      stage,
      open: [0, 0],
      offers: [["Extra life", 680]],
    })
      .steps.filter((s) => /extra li[fv]e/i.test(s.name))
      .reduce((n, s) => n + s.cost / 680, 0);
  assert.equal(at(3000, 0, "wave"), 1);
  assert.equal(at(3000, 2, "wave"), 0);
  assert.equal(at(3000, 0, "boss"), 2);
  assert.equal(at(3000, 0, "final"), 3);
});
test("The spare pin never holds a winning item that is far out of reach", () => {
  const p = shop({
    ...hood,
    gold: 900,
    open: [0, 0],
    offers: [["Swift Blink", 7800]],
  });
  assert.ok(!names(p, "pin").includes("Swift Blink"));
});
test("Items that usually finish as an upgrade are not marked down", () => {
  assert.ok(itemLift("Hoodwink", "greater_crit") > 0);
  assert.ok(itemLift("Hoodwink", "maelstrom") < 0);
  assert.equal(offerLift("Hoodwink", "maelstrom"), 0);
  assert.equal(itemPoints(5), 8);
  assert.equal(itemPoints(-5), -6);
});
