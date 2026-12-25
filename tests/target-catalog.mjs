// Run explicitly with node tests/target-catalog.mjs. This is a synthetic
// planner sweep, independent of OCR and any player's saved game or database.
import assert from "node:assert/strict";
import catalog from "../reference/midway/catalog.json" with { type: "json" };
import templates from "../scripts/puppet-labels.json" with { type: "json" };
import { eid } from "../src/context.ts";
import { plan } from "../src/shop.ts";

const entries = catalog.map((e) => ({ ...e, collection: "midway" }));
const heroes = entries.filter((e) => e.kind === "hero");
const item = entries.find(
  (e) => e.kind === "item" && e.name === "Dragon Lance",
);
const host = eid(item);
const colors = ["green", "blue", "purple", "yellow"];
const covered = new Set();
const counts = { duplicate: 0, cleanse: 0, placement: 0 };

function choice(hero, held, grade, effect, action) {
  const clean = action === "cleanse";
  const text = clean ? effect + " / Agility -12" : effect;
  const curse = clean ? "attached" : "none";
  const inventory = [
    {
      name: item.name,
      host,
      slot: 0,
      colors: [colors[grade], "empty"],
      redRims: clean ? [0] : [],
      occupied: 1,
      empty: 1,
      seen: 1000,
      source: "Item tooltip",
      bindings: [{ index: 0, effect: text, curse, source: "Item tooltip" }],
      effects: [text],
      curse,
    },
  ];
  const result = plan({
    catalog: entries,
    hero,
    round: "shop",
    gold: 5000,
    lives: 1,
    inventory,
    positions: { 0: host },
    owned: [item, ...held],
    incoming:
      action === "placement"
        ? {
            tier: ["Common", "Uncommon", "Rare", "Legendary"][grade],
            effect,
            complete: true,
            curse: "none",
            slot: -1,
            index: -1,
          }
        : undefined,
    offers: [],
  });
  if (action === "placement") {
    const p = result.placement;
    return { ...p?.choices[0], state: p?.state, available: false };
  }
  const target = result.targets.find((t) => t.action === action);
  assert.ok(target, action);
  return target;
}

for (const [key, levels] of Object.entries(templates.levels)) {
  const name = templates.labels[key]?.split(" · ")[0];
  const isSouvenir = key.startsWith("relic_");
  const entry = entries.find(
    (e) => e.name === name && e.kind === (isSouvenir ? "souvenir" : "ability"),
  );
  // Only hero and souvenir templates with a corresponding in-game entry
  // are in scope. Universal tools and item bonuses have no hero restriction.
  const hero = entry?.hero || entry?.pool?.[0];
  if (!hero) continue;
  const wrongHero = heroes.find(
    (h) =>
      !entries.some(
        (e) => e.kind === "ability" && e.name === name && e.hero === h.name,
      ),
  );
  assert.ok(wrongHero, key);
  const held = isSouvenir ? [entry] : [];
  for (const [grade, line] of levels.entries()) {
    if (!line) continue;
    const effect = name + " · " + line;
    // Only legendary rolls are guaranteed to clear the Duplicator threshold.
    const actions =
      grade === 3
        ? ["cleanse", "duplicate", "placement"]
        : ["cleanse", "placement"];
    for (const action of actions) {
      const context = [hero, key, colors[grade], action, effect].join(" / ");
      const target = choice(hero, held, grade, effect, action);
      assert.equal(target.state, "ready", context);
      assert.equal(target.host, host, context);
      assert.equal(target.index, action === "placement" ? 1 : 0, context);
      assert.equal(target.available, false, context);
      const incompatible = choice(wrongHero.name, [], grade, effect, action);
      assert.notEqual(
        incompatible.state,
        "ready",
        wrongHero.name + " accepted " + context,
      );
      counts[action]++;
      covered.add(hero);
    }
  }
}

assert.deepEqual(covered, new Set(heroes.map((e) => e.name)));
// Client 7045 baseline. Never silently lose families of previously tested rolls.
assert.ok(counts.duplicate >= 790, JSON.stringify(counts));
assert.ok(counts.cleanse >= 2392, JSON.stringify(counts));
assert.equal(counts.placement, counts.cleanse);
console.log(
  "Synthetic target checks passed ·",
  covered.size,
  "heroes ·",
  counts.duplicate,
  "legendary copies ·",
  counts.cleanse,
  "attached penalties ·",
  counts.placement,
  "placements ·",
  counts.duplicate + counts.cleanse + counts.placement,
  "incompatible rolls rejected",
);
