import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recognize } from "../src/vision.ts";
import { Stability, useOffers } from "../src/autofill.ts";
import { eid, specials } from "../src/context.ts";
import { fresh, restoreDraft } from "../src/run.ts";
import { plan } from "../src/shop.ts";

const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync(
      new URL("../reference/" + collection + "/catalog.json", import.meta.url),
      "utf8",
    ),
  ).map((e) => ({ ...e, collection })),
);
const hero = "Dawnbreaker";
const catalog = [...entries, ...specials(entries)];
const library = new Map(catalog.map((e) => [eid(e), e]));
const box = (text, x, y) => ({
  text,
  x: x - text.length * 2,
  y: y - 3,
  w: text.length * 4,
  h: 6,
});
const main = (name, x, price) => [
  box(name, x, 75),
  box("TOTAL:", x - 24, 147),
  box(price, x + 10, 147),
];
const part = (name, x, y, price) => [
  box(name, x - 30 + name.length * 2, y),
  box(price, x - 7, y + 11),
];

// Reconstruct the first Dawnbreaker shop from text boxes alone. Three main
// cards, one ability, two discounts and seven components exceeded the old cap.
function firstShop() {
  return recognize(
    {
      width: 1460,
      height: 611,
      preview: "",
      words: [
        ...main("ASSAULT CUIRASS", 473, "5,486"),
        ...main("GIANT'S RING", 644, "5,871"),
        ...main("DESOLATOR", 815, "4,121"),
        box("AUGMENTS", 983, 74),
        box("SOLAR GUARDIAN", 986, 96),
        box("DAMAGE PER PULSE: +40", 974, 110),
        box("HEAL PER PULSE: +50", 974, 118),
        box("990", 982, 148),
        box("LIMITED TIME OFFER", 988, 169),
        box("NULL TALISMAN", 1004, 195),
        box("409", 995, 221),
        box("WRAITH BAND", 1004, 254),
        box("409", 995, 280),
        ...part("BUCKLER", 473, 178, "695"),
        ...part("HYPERSTONE", 473, 269, "2,318"),
        ...part("RING OF HEALTH", 644, 178, "721"),
        ...part("REAVER", 644, 214, "2,884"),
        ...part("OGRE AXE", 644, 250, "1,030"),
        ...part("MITHRIL HAMMER", 815, 178, "1,648"),
        ...part("ORB OF BLIGHT", 815, 214, "567"),
      ],
    },
    entries,
    hero,
  );
}

test("Dawnbreaker first shop clears the souvenir prompt and keeps all 13 paid offers", () => {
  const gate = new Stability();
  const reading = firstShop();
  assert.equal(reading.layout, "panel");
  assert.deepEqual(reading.warnings, []);
  assert.equal(reading.reliable, true);
  assert.equal(reading.offers.length, 13);
  assert.equal(gate.step(reading), "confirming");
  assert.equal(gate.step(firstShop()), "apply");
  const draft = useOffers({ ...fresh(hero), round: "souvenir" }, reading);
  assert.equal(draft.round, "shop");
  assert.equal(draft.items.length, 13);
  assert.equal(draft.prices["midway/item/mithril_hammer"], "1648");
  assert.equal(draft.cards["midway/item/mithril_hammer"].parent, "Desolator");
  assert.equal(
    draft.effects["midway/ability/dawnbreaker_solar_guardian"],
    "Damage per pulse +40 / Heal per pulse +50",
  );
  const restored = restoreDraft(JSON.stringify(draft), hero, library);
  assert.deepEqual(restored.items, draft.items);
  const result = plan({
    hero,
    catalog,
    round: restored.round,
    gold: 1700,
    lives: 3,
    owned: [library.get("midway/souvenir/dark_carnival_relic_gleaming_hammer")],
    offers: restored.items.map((id) => ({
      entry: library.get(id),
      cost: Number(restored.prices[id]),
      effect: restored.effects[id],
    })),
  });
  assert.equal(result.ranked.length, 13);
});
