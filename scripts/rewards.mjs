// Rebuild after changing the local Aegis catalogs. Reads only the game-derived
// reference indexes. No network dependency, downloaded replay or player data.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";

function entries(collection) {
  const file = new URL(
    "../reference/" + collection + "/catalog.json",
    import.meta.url,
  );
  return JSON.parse(readFileSync(file, "utf8"));
}
const heroes = new Map(),
  items = new Map(),
  souvenirs = new Map();
for (const e of entries("dota")) {
  if (e.kind === "item" && e.category === "Item")
    items.set("item_" + e.key, e.name);
}
for (const e of entries("midway")) {
  if (e.kind === "hero") heroes.set("npc_dota_hero_" + e.key, e.name);
  if (e.kind === "souvenir") souvenirs.set("item_" + e.key, e.name);
  if (
    e.kind === "item" &&
    !["Augment tool", "Event carry", "Event consumable", "Revive"].includes(
      e.category,
    )
  )
    items.set("item_" + e.key, e.name);
}
// The add-on's npc_items_custom.txt uses the Tranquil Boots texture and
// addon_english.txt uses the regular catalog display name. Match only the
// label here. The event item has its own behavior and ID (12852).
assert.equal(items.get("item_tranquil_boots"), "Tranquil Boots");
items.set("item_dc_tranquil_boots", items.get("item_tranquil_boots"));
assert.equal(heroes.size, 31);
assert.equal(souvenirs.size, 184);
assert.equal(
  souvenirs.get("item_dark_carnival_relic_seed_repeater"),
  "Seed Repeater",
);
assert.equal(items.get("item_greater_crit"), "Daedalus");

function generate(name, table) {
  const cases = Array.from(table)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => {
      assert(/^[a-zA-Z0-9_]+$/.test(key));
      return (
        "        " + JSON.stringify(key) + " => " + JSON.stringify(value) + ","
      );
    })
    .join("\n");
  return (
    "pub(super) fn " +
    name +
    "(key: &str) -> Option<&'static str> {\n    Some(match key {\n" +
    cases +
    "\n        _ => return None,\n    })\n}\n"
  );
}
const dir = new URL("../src-tauri/src/rewards/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(
  new URL("names.rs", dir),
  "// Generated from local catalog labels by scripts/rewards.mjs.\n" +
    generate("hero", heroes) +
    "\n" +
    generate("item", items) +
    "\n" +
    generate("souvenir", souvenirs),
);
console.log(
  heroes.size +
    " heroes, " +
    items.size +
    " items, " +
    souvenirs.size +
    " souvenirs",
);
