import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../src/shop.ts";
import { eid } from "../src/context.ts";
import { loadCatalog } from "../scripts/plans/catalog.mjs";
import { loadBook } from "../scripts/plans/shops.mjs";

const catalog = loadCatalog(),
  book = loadBook();
const find = (name, hero) =>
  catalog.find(
    (e) => e.name === name && e.kind !== "hero" && (!e.hero || e.hero === hero),
  );
function shop(hero, opener, gear, cards, gold = 3400, lives = 2) {
  const owned = gear.map((n) => find(n, hero)),
    first = find(opener, hero);
  return plan({
    catalog,
    book,
    builds: [],
    hero,
    round: "shop",
    gold,
    goldKnown: true,
    lives,
    livesKnown: true,
    owned: [...owned, first],
    positions: Object.fromEntries(owned.map((e, i) => [i, eid(e)])),
    augments: [],
    inventory: [],
    stats: { level: 17 },
    context: { stage: "wave", opener: eid(first) },
    offers: cards.map(([name, cost]) => ({ entry: find(name, hero), cost })),
  });
}
const names = (r) => r.picks.map((x) => x.entry.name);
const cards = [
  ["Echo Sabre", 2700],
  ["Pipe of Insight", 3050],
  ["Extra life", 680],
];
const dawn = (gear, ...rest) =>
  shop(
    "Dawnbreaker",
    "Gleaming Hammer",
    ["Power Treads", ...gear],
    cards,
    ...rest,
  );

test("Two defensive items and no damage: the damage item comes next", () => {
  const r = dawn(["Ristul's Devotion", "Consecrated Wraps"]);
  assert.ok(names(r).includes("Echo Sabre"), names(r).join());
  assert.match(
    r.picks.find((x) => x.entry.name === "Echo Sabre").reasons.join(" "),
    /all defense so far/,
  );
});
test("One defensive item, or a damage item already there, changes nothing", () => {
  for (const gear of [
    ["Ristul's Devotion"],
    ["Ristul's Devotion", "Consecrated Wraps", "Daedalus"],
  ])
    assert.ok(
      !dawn(gear).ranked.some((x) => /all defense/.test(x.reasons.join(" "))),
    );
});
test("A caster is not sent after attack items", () => {
  const r = shop(
    "Crystal Maiden",
    "Old Pebble",
    ["Arcane Boots", "Pipe of Insight", "Glimmer Cape"],
    cards,
  );
  assert.ok(!r.ranked.some((x) => /all defense/.test(x.reasons.join(" "))));
});
test("With no spare life a revive still comes first", () => {
  const r = dawn(["Ristul's Devotion", "Consecrated Wraps"], 3400, 0);
  assert.ok(names(r).includes("Extra life"), names(r).join());
});
test("A damage item just out of reach is kept for the next shop", () => {
  const r = dawn(["Ristul's Devotion", "Consecrated Wraps"], 2000);
  assert.equal(r.route.pin?.name, "Echo Sabre");
});
