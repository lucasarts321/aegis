import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { plan, usedParts } from "../src/shop.ts";
import { example, fresh, record, restoreDraft } from "../src/run.ts";
const rows = JSON.parse(
  readFileSync("reference/midway/catalog.json", "utf8"),
).map((e) => ({ ...e, collection: "midway" }));
const id = (e) => "midway/" + e.kind + "/" + e.key,
  byId = new Map(rows.map((e) => [id(e), e]));
const named = (n) => {
  const e = rows.find((e) => e.name === n);
  assert(e, n);
  return e;
};
const priced = (name, cost) => ({ entry: named(name), cost });
const sample = example();
const offers = sample.items.map((k) => ({
  entry: byId.get(k),
  cost: +sample.prices[k],
}));
const base = {
  hero: "Dawnbreaker",
  lives: 0,
  gold: 2756,
  owned: [],
  offers,
  round: "shop",
};
const picked = (result) => result.picks.map((p) => p.entry.name);
test("photographed prices, life reserve, build path and totals", () => {
  const p = plan(base);
  assert.deepEqual(picked(p), ["Extra life", "Cloak"]);
  assert.equal(p.remaining, 1149);
  assert.equal(p.target.entry.name, "Pipe of Insight");
  assert.equal(plan({ ...base, lives: 1 }).remaining, 47);
  assert.deepEqual(picked(plan({ ...base, gold: 927 })), ["Extra life"]);
  assert.deepEqual(picked(plan({ ...base, gold: 679 })), []);
});
test("an item out of reach is not written off for being rare early", () => {
  // Winners seldom have the gold for Pipe in the first shops, but do finish it
  // later. Its parts are worth buying, and the gold needs a purpose.
  const p = plan({ ...base, lives: 1 });
  assert.equal(p.target.entry.name, "Pipe of Insight");
  assert.deepEqual(picked(p), ["Cloak", "Ring of Tarrasque"]);
});
test("the last shop buys a second life before other gear, but not before Eul’s", () => {
  const shop = (stage, more = {}) =>
    plan({
      ...base,
      hero: "Sniper",
      gold: 1750,
      offers: [priced("Extra life", 680), priced("Daedalus", 990)],
      context: { stage },
      ...more,
    });
  assert.deepEqual(picked(shop("final")), ["Extra life"]);
  assert.equal(shop("final").picks[0].quantity, 2);
  // Out of reach, so the rest goes to gear. More shops follow an approach.
  const kept = ["Daedalus", "Extra life"];
  for (const p of [
    shop("approach"),
    shop("final", {
      gold: 1359,
      offers: [priced("Extra life", 680), priced("Daedalus", 600)],
    }),
  ])
    assert.deepEqual(picked(p).sort(), kept);
  assert.deepEqual(picked(shop("final", { livesKnown: false })), ["Daedalus"]);
  const eul = shop("final", {
    lives: 1,
    gold: 2248,
    offers: [
      priced("Extra life", 680),
      priced("Eul's Scepter of Divinity", 1900),
    ],
  });
  assert.deepEqual(picked(eul), ["Eul's Scepter of Divinity"]);
});
test("unreported extra lives do not reserve the budget for a revive", () => {
  const p = plan({ ...base, livesKnown: false });
  assert(!picked(p).includes("Extra life"));
  assert.equal(p.ranked.find((o) => o.entry.name === "Extra life").score, 0);
  assert(
    p.ranked.every((o) => !o.reasons.join(" ").includes("No revives left")),
  );
});
test("requires actual prices, supports free offers, rejects invalid amounts", () => {
  assert.throws(() => plan({ ...base, gold: -1 }));
  assert.throws(() => plan({ ...base, offers: [priced("Cloak", -3)] }));
  assert.deepEqual(
    picked(plan({ ...base, offers: [...offers, priced("Bloodstone", null)] })),
    [],
  );
  assert.deepEqual(
    picked(plan({ ...base, gold: 0, offers: [priced("Cloak", 0)] })),
    ["Cloak"],
  );
});
test("budget and recipe constraints across shop subsets", () => {
  for (let m = 0; m < 1 << offers.length; m++)
    for (const gold of [0, 495, 680, 927, 1607, 1782, 2756, 3868, 4548, 10000])
      for (const lives of [0, 1, 3]) {
        const shop = offers.filter((_, i) => m & (1 << i));
        const p = plan({ ...base, offers: shop, gold, lives });
        assert(p.remaining >= 0);
        assert.equal(
          p.remaining + p.picks.reduce((s, o) => s + o.cost, 0),
          gold,
        );
        assert(p.picks.every((x) => shop.some((s) => s.entry === x.entry)));
        if (picked(p).includes("Pipe of Insight"))
          assert(
            !picked(p).some((n) => n === "Cloak" || n === "Ring of Tarrasque"),
          );
      }
});
test("all 31 heroes get useful purchases and one free pick from their own pool", () => {
  const heroes = rows.filter((e) => e.kind === "hero");
  assert.equal(heroes.length, 31);
  for (const { name: hero } of heroes) {
    const pool = rows.filter((e) => e.pool?.includes(hero));
    const shop = pool
      .filter((e) => e.kind === "item")
      .map((entry) => ({ entry, cost: 500 }));
    const choices = pool
      .filter((e) => e.kind === "souvenir")
      .map((entry) => ({ entry, cost: null }));
    const p = plan({
      ...base,
      offers: choices,
      round: "souvenir",
      gold: 0,
      hero,
    });
    assert.equal(p.picks.length, 1, hero);
    assert.equal(p.remaining, 0);
    const owned = [p.picks[0].entry];
    assert.notEqual(
      plan({ ...base, offers: choices, hero, round: "souvenir", owned })
        .picks[0].entry,
      owned[0],
    );
    const r = plan({
      ...base,
      offers: shop.slice(0, 12),
      hero,
      owned,
      gold: 1200,
    });
    assert(r.picks.length > 0, hero);
    assert(r.picks.length <= 2);
  }
});
test("same shop changes with hero, inventory and available gold", () => {
  const offers = [priced("Bloodstone", 800), priced("Moon Shard", 800)];
  const x = { ...base, hero: "Timbersaw", gold: 800, offers };
  assert.deepEqual(picked(plan(x)), ["Bloodstone"]);
  assert.deepEqual(picked(plan({ ...x, hero: "Sniper" })), ["Moon Shard"]);
  assert.deepEqual(picked(plan({ ...x, owned: [named("Bloodstone")] })), []);
  assert.deepEqual(picked(plan({ ...x, gold: 799 })), []);
});
test("purchase log consumes known parts, keeps gold exact, and clears outdated prices", () => {
  const cloak = id(named("Cloak")),
    pipe = id(named("Pipe of Insight")),
    life = id(named("Extra life"));
  const afterLife = record(sample, life, byId);
  assert.equal(afterLife.gold, "2076");
  assert.equal(afterLife.lives, 1);
  assert(!afterLife.gear.length);
  const after = record(afterLife, cloak, byId);
  assert.equal(after.gold, "1149");
  assert.equal(after.prices[pipe], undefined);
  assert.equal(record(after, pipe, byId), after);
  assert(usedParts(named("Pipe of Insight"), [named("Cloak")]).has("cloak"));
  const upgraded = record(
    { ...after, prices: { ...after.prices, [pipe]: "1100" } },
    pipe,
    byId,
  );
  assert.equal(upgraded.gold, "49");
  assert.deepEqual(upgraded.gear, [pipe]);
  assert.equal(record(upgraded, pipe, byId), upgraded);
  assert.deepEqual(
    restoreDraft(JSON.stringify(upgraded), upgraded.hero, byId),
    upgraded,
  );
});
test("logged free and paid souvenirs change the build and can’t be counted twice", () => {
  const key = id(named("Warped Saw")),
    other = id(named("Fishing Pole"));
  const r = {
    ...fresh("Timbersaw"),
    gold: "1600",
    items: [key],
    choices: [key, other],
    prices: { [key]: "800" },
  };
  const free = record({ ...r, round: "souvenir" }, key, byId);
  assert.deepEqual(free.souvenirs, [key]);
  assert.equal(free.gold, "1600");
  assert.deepEqual(free.choices, []);
  assert.deepEqual(free.items, []);
  const paid = record(r, key, byId);
  assert.deepEqual(paid.souvenirs, [key]);
  assert.equal(paid.gold, "800");
  assert.deepEqual(paid.choices, [other]);
});
