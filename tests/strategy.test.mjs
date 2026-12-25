import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rate, focus, boots, isInventoryOnly } from "../src/strategy.ts";
import { plan } from "../src/shop.ts";
import { fullRecipes } from "../src/recipes.ts";

function load(collection) {
  return JSON.parse(
    readFileSync(
      new URL("../reference/" + collection + "/catalog.json", import.meta.url),
      "utf8",
    ),
  );
}
const catalog = load("midway");
const dota = load("dota");
const heroes = catalog.filter((e) => e.kind === "hero");
const offers = catalog.filter((e) => ["item", "souvenir"].includes(e.kind));
function get(name) {
  const entry =
    offers.find((e) => e.name === name) ??
    dota.find((e) => e.kind === "item" && e.name === name);
  assert.ok(entry, "Missing fixture " + name);
  return entry;
}
function score(hero, name, ...owned) {
  return rate(hero, get(name), owned.map(get)).score;
}
test("Temporary inventory never becomes a shop pick or changes build scores", () => {
  const temporary = [
    "Fragile Egg",
    "Tome of Aghanim",
    "Scroll of Aghanim",
    "Augment",
    "Augment Cleanser",
    "Augment Duplicator",
    "Augment Extractor",
    "Augment Upgrader",
  ].map(get);
  assert.deepEqual(new Set(offers.filter(isInventoryOnly)), new Set(temporary));
  assert.equal(get("Fragile Egg").key, "dark_carnival_fragile_egg");
  const hero = "Dawnbreaker";
  for (const card of temporary)
    assert.equal(rate(hero, card, []).score, 0, card.name);
  const result = plan({
    hero,
    round: "shop",
    gold: 3000,
    lives: 1,
    owned: [],
    offers: temporary.map((entry) => ({ entry, cost: 0 })),
  });
  assert.deepEqual(result.picks, []);
  // An extra occupied slot must not trigger the two-item thresholds for
  // missing damage, defense or recovery, even with a real item equipped.
  for (const build of [[], [get("Boots of Speed")]]) {
    for (const card of offers) {
      assert.deepEqual(
        rate(hero, card, [...build, ...temporary]),
        rate(hero, card, build),
        card.name,
      );
    }
  }
});
test("Each Midway hero has a distinct focus and explained rankings for all listed cards", () => {
  assert.equal(heroes.length, 31);
  assert.equal(new Set(heroes.map((h) => focus(h.name))).size, heroes.length);
  for (const { name: hero } of heroes) {
    assert.notEqual(focus(hero), focus("INVALID"));
    const high = { item: 0, souvenir: 0 };
    for (const card of offers) {
      const r = rate(hero, card, []);
      assert(Number.isFinite(r.score) && r.score >= 0 && r.score <= 100);
      assert(
        r.reasons.length > 0 && r.reasons.every((s) => s.trim().length > 0),
      );
      assert(!r.reasons[0].startsWith("No verified"), card.name);
      if (card.hero && card.hero !== hero) assert.equal(r.score, 0);
      if (card.pool?.includes(hero))
        high[card.kind] = Math.max(high[card.kind], r.score);
    }
    assert(high.item >= 60 && high.souvenir >= 80, hero);
  }
});
test("Midway recipe ingredients present in either library have a role", () => {
  const parts = new Set(
    offers
      .filter((e) => e.kind === "item")
      .flatMap((e) => (fullRecipes[e.key] ?? []).flat()),
  );
  for (const key of parts) {
    const ingredient = [...offers, ...dota].find(
      (e) => e.kind === "item" && e.key === key,
    );
    if (ingredient)
      assert(
        !rate("Timbersaw", ingredient, []).reasons[0].startsWith("No verified"),
        key,
      );
  }
  assert(
    score("Timbersaw", "Meteor Hammer") > score("Timbersaw", "Moon Shard"),
  );
});
test("The same offers change order for a spell build and an attack build", () => {
  assert(score("Sniper", "Mjollnir") > score("Sniper", "Bloodstone"));
  assert(score("Timbersaw", "Bloodstone") > score("Timbersaw", "Mjollnir"));
  assert(
    score("Dawnbreaker", "Pipe of Insight") >
      score("Dawnbreaker", "Moon Shard"),
  );
  assert(score("Axe", "Bloody Banner") > score("Axe", "Razzil's Midas Tonic"));
});
test("Owned effects shift priorities and explain specific interactions", () => {
  for (const [hero, item, owned] of [
    ["Timbersaw", "Bloodstone", "Warped Saw"],
    ["Sniper", "Moon Shard", "Flightless Tachi"],
    ["Invoker", "Spell Prism", "Octarine Core"],
    ["Ursa", "Rampage Paws", "Dirty Claws"],
    ["Dawnbreaker", "Solar Battery", "Sunward Armor"],
    ["Largo", "Frogling Flippers", "Bottomless Gullet"],
    ["Hoodwink", "Bandit's Net", "Conifer Caltrops"],
    ["Bex & Bogg", "Fertile Wraps", "Bloated Bilesac"],
  ]) {
    const r = rate(hero, get(item), [get(owned)]);
    assert(r.score > score(hero, item), hero + " " + item);
    assert(r.reasons[0].includes(owned));
  }
  assert(
    score("Sniper", "Satanic", "Moon Shard", "Daedalus") >
      score("Sniper", "Mjollnir", "Moon Shard", "Daedalus"),
  );
  assert(score("Sniper", "Mjollnir") > score("Sniper", "Satanic"));
  assert(
    score("Lina", "Mjollnir", "Brightest Core") >
      score("Lina", "Octarine Core", "Brightest Core"),
  );
  assert(score("Lina", "Octarine Core") > score("Lina", "Mjollnir"));
});
test("Duplicate gear, incompatible relics and inferior components are avoided", () => {
  assert.equal(score("Timbersaw", "Bloodstone", "Bloodstone"), 0);
  assert.equal(score("Timbersaw", "Warped Saw", "Warped Saw"), 0);
  assert.equal(score("Timbersaw", "Nothl Spear", "Gorgon's Gem"), 0);
  assert.equal(score("Timbersaw", "Gorgon's Gem", "Nothl Spear"), 0);
  assert(score("Dawnbreaker", "Cloak", "Pipe of Insight") < 40);
  assert(score("Dawnbreaker", "Extra life", "Extra life") > 0);
  assert(boots.has("Power Treads"));
  assert(score("Sniper", "Power Treads", "Phase Boots") < 40);
  assert(score("Sniper", "Power Treads", "Boots of Speed") > 40);
  assert(score("Invoker", "Aziyog Scythe") < 40);
  assert(
    rate("Timbersaw", { kind: "item", key: "unknown", name: "Unknown" }, [])
      .score < 40,
  );
});
test("Build input order does not change the rating or explanations", () => {
  const build = [
    "Warped Saw",
    "Spell Prism",
    "Ristul's Devotion",
    "Blade Mail",
  ].map(get);
  const reversed = [...build].reverse();
  for (const card of offers) {
    assert.deepEqual(
      rate("Timbersaw", card, build),
      rate("Timbersaw", card, reversed),
    );
  }
});
