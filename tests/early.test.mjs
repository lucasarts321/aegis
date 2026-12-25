import test from "node:test";
import assert from "node:assert/strict";
import { eid } from "../src/context.ts";
import { FILL_SLOTS, fillBudget, skillLine } from "../src/early.ts";
import { bestAntiques, itemLift } from "../src/item-lift.ts";
import { fullRecipes } from "../src/recipes.ts";
import { plan } from "../src/shop.ts";
import { sheet } from "../src/stats.ts";
import { shopPlan } from "../src/shop-plan.ts";
import { antiques } from "../scripts/antique-list.mjs";
import { loadCatalog } from "../scripts/plans/catalog.mjs";
import { loadBook } from "../scripts/plans/shops.mjs";

const catalog = loadCatalog(),
  book = loadBook();
const find = (kind, key) =>
  catalog.find((e) => e.kind === kind && e.key === key);
const item = (key) => find("item", key);
const pebble = find("souvenir", "dark_carnival_relic_old_pebble");
const life = {
  entry: catalog.find((e) => e.key === "dark_carnival_life_pickup"),
  cost: 680,
  pinnable: false,
};
const bara = (more) => {
  const owned = more.owned ?? [item("boots")];
  return plan({
    hero: "Spirit Breaker",
    round: "shop",
    gold: 1500,
    lives: 0,
    livesKnown: true,
    goldKnown: true,
    catalog,
    book,
    context: { stage: "wave", opener: eid(pebble) },
    positions: Object.fromEntries(owned.map((e, i) => [i, eid(e)])),
    stats: { level: 4 },
    offers: [],
    ...more,
    owned: [...owned, pebble],
  });
};
const names = (r) => r.picks.map((p) => p.entry.name);
// Armor read from the game: 4, where winners have around 8 at this level.
const thin = { level: 5, armor: 4 };
const ring = { entry: item("ring_of_protection"), cost: 175 };
const helm = { entry: item("helm_of_iron_will"), cost: 900 };
const cheap = [ring, helm];

test("A cheap item needs a proven gap, a strong augment or a wanted item", () => {
  const why = (r) =>
    Object.fromEntries(r.picks.map((p) => [p.entry.name, p.reasons[0]]));
  // Short on armor.
  const short = why(bara({ offers: [helm], stats: thin }));
  assert.match(
    short["Helm of Iron Will"],
    /^Armor is low \(4, winners have 8\)\. Adds 4\.$/,
  );
  // Same shop with enough armor, or with armor the game didn't show.
  assert.deepEqual(
    names(bara({ offers: [ring], stats: { level: 5, armor: 9 } })),
    [],
  );
  assert.deepEqual(names(bara({ offers: [ring] })), []);
  // The first item closes the gap, so the second has no reason left.
  const both = bara({ offers: cheap, stats: thin });
  assert.ok(both.picks.filter((p) => p.fills).length <= 1);
  // A strong augment for the first souvenir counts by itself.
  const pebbled = {
    ...ring,
    effect: "Old Pebble · Armor per growth +2",
  };
  assert.deepEqual(names(bara({ offers: [pebbled] })), ["Ring of Protection"]);
  // A drawback on the roll, or no reason at all, does not.
  const cursed = { ...ring, effect: "All stats -2" };
  assert.deepEqual(names(bara({ offers: [cursed] })), []);
});

test("Later, for Invoker and without a level the old advice stays", () => {
  for (const x of [
    { stats: { level: 20, armor: 4 } },
    { hero: "Invoker", stats: thin },
    { stats: undefined },
  ])
    assert.ok(!bara({ offers: cheap, ...x }).picks.some((p) => p.fills));
});

test("A pinned augment for the first souvenir stays in reach", () => {
  const vanguard = {
    entry: item("vanguard"),
    cost: 2200,
    effect: "Old Pebble · Armor per growth +2",
  };
  const armor = { entry: item("helm_of_iron_will"), cost: 400 };
  // 200 short: a 400 gold item still leaves it one shop away.
  const near = bara({ gold: 2000, offers: [vanguard, armor], stats: thin });
  assert.equal(near.route.pin.name, "Vanguard");
  assert.deepEqual(names(near), ["Helm of Iron Will"]);
  assert.equal(near.route.pin.afterBuys, 600);
  assert.equal(fillBudget(1000, 2200), 200);
  assert.equal(fillBudget(1600, 2200), 100);
  assert.equal(fillBudget(900), 900);
});

test("Antiques count by what they win at equal wealth", () => {
  // Expensive ones that rich runs end with do not count as winning items.
  assert.ok(itemLift("Spirit Breaker", "dc_giants_ring") <= -0.1);
  assert.ok(itemLift("Hoodwink", "dc_ballista") >= 0.1);
  assert.equal(itemLift("Axe", "dc_ballista"), undefined);
  for (const h of catalog.filter((e) => e.kind === "hero"))
    for (const k of bestAntiques(h.name)) assert.ok(item(k), h.name + " " + k);
  // Every listed antique has a recipe.
  assert.equal(antiques.length, 31);
  for (const k of antiques) assert.ok(fullRecipes[k], k);
});

test("Spare lives wait until level 8, but one is kept for a boss", () => {
  const lives = (x) =>
    bara({ gold: 2500, offers: [life], ...x }).picks.find(
      (p) => p.entry === life.entry,
    )?.quantity ?? 0;
  assert.equal(lives({}), 0);
  assert.equal(lives({ context: { stage: "boss" } }), 1);
  assert.ok(lives({ stats: { level: 8 } }) >= 1);
  assert.ok(lives({ stats: undefined }) >= 1);
});

test("The plan says why there is no life and names the first skill", () => {
  const owned = [item("boots")];
  const result = bara({ offers: [life, ...cheap] });
  const view = shopPlan({
    result,
    gold: 1500,
    lives: 0,
    context: { stage: "wave" },
    owned,
    inventory: [],
    opener: "Old Pebble",
  });
  assert.ok(
    view.missed.includes("No extra lives. Items help more until level 8."),
  );
  assert.equal(skillLine("Hoodwink", 1), "Skill Acorn Shot first.");
  assert.equal(
    skillLine("Gyrocopter", 4),
    "Max Rocket Barrage first, not Homing Missile.",
  );
  assert.equal(skillLine("Gyrocopter", 12), undefined);
  assert.equal(skillLine("Spirit Breaker", 1), undefined);
  const abilities = catalog.filter((e) => e.kind === "ability");
  for (const h of catalog.filter((e) => e.kind === "hero"))
    for (const level of [1, 4]) {
      const line = skillLine(h.name, level);
      if (line)
        assert.ok(
          abilities.some((a) => a.hero === h.name && line.includes(a.name)),
          line,
        );
    }
});

test("Random early shops never overspend, crowd the slots or push a pin back", () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (l) => l[Math.floor(random() * l.length)];
  const heroes = catalog.filter(
    (e) => e.collection === "midway" && e.kind === "hero",
  );
  const items = catalog.filter(
    (e) =>
      e.collection === "midway" &&
      e.kind === "item" &&
      !e.key.startsWith("dark_carnival") &&
      e.category !== "Consumable",
  );
  let filled = 0;
  for (let i = 0; i < 600; i++) {
    const hero = pick(heroes).name;
    const owned = [
      ...new Set(
        Array.from({ length: 1 + Math.floor(random() * 5) }, () => pick(items)),
      ),
    ];
    const level = 1 + Math.floor(random() * 12);
    const stats = {
      level,
      ...sheet(
        hero,
        level,
        owned.map((e) => e.key),
      ),
    };
    const gold = 300 + Math.floor(random() * 3500);
    const offers = [
      ...new Set(Array.from({ length: 7 }, () => pick(items))),
    ].map((entry) => ({ entry, cost: 150 + Math.floor(random() * 2600) }));
    const input = {
      hero,
      gold,
      lives: 1,
      owned,
      offers,
      stats,
      context: { stage: pick(["wave", "boss"]) },
    };
    const r = bara(input),
      old = bara({ ...input, stats: undefined });
    const spent = r.picks.reduce((n, p) => n + p.cost * (p.quantity ?? 1), 0);
    assert.equal(r.remaining, gold - spent);
    assert.ok(r.remaining >= 0);
    const fills = r.picks.filter((p) => p.fills);
    filled += fills.length;
    for (const p of fills)
      assert.match(p.reasons[0], / is low |A strong augment for your build/);
    const slots =
      owned.filter((e) => !r.consumed.includes(e.key)).length +
      r.picks.filter((p) => p.entry.kind === "item").length;
    if (fills.length) assert.ok(slots <= FILL_SLOTS);
    const pin = r.route?.pin;
    if (pin && fills.length) {
      const before = r.remaining + fills.reduce((n, p) => n + p.cost, 0);
      const shops = (left) => Math.ceil(Math.max(0, pin.cost - left) / 700);
      assert.equal(shops(r.remaining), shops(before));
    }
    assert.ok(!old.picks.some((p) => p.fills));
  }
  assert.ok(filled > 10, "filled " + filled);
});

test("A team item gets a nudge, but never over a first-souvenir augment", () => {
  const vladmir = { entry: item("vladmir"), cost: 1200 };
  const nudged = (offers) =>
    bara({ gold: 1600, offers })
      .ranked.find((r) => r.entry.key === "vladmir")
      .reasons.some((r) => r.startsWith("Helps the whole team"));
  assert.ok(nudged([vladmir]));
  const pebbled = {
    entry: item("bracer"),
    cost: 700,
    effect: "Old Pebble · Armor per growth +2",
  };
  assert.ok(!nudged([vladmir, pebbled]));
});
