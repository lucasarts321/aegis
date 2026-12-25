// Items are judged with their augments. The shops are from the Spirit Breaker
// run of 2026-12-24, which started with Old Pebble.
import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../src/shop.ts";
import { shopPlan } from "../src/shop-plan.ts";
import { readRoll } from "../src/route.ts";
import { partRarity, shopMarkup } from "../src/roll-worth.ts";
import { eid } from "../src/context.ts";
import { loadCatalog } from "../scripts/plans/catalog.mjs";
import { loadBook } from "../scripts/plans/shops.mjs";

const catalog = loadCatalog(),
  book = loadBook();
const find = (name) =>
  catalog.find(
    (e) =>
      e.name === name &&
      e.kind !== "hero" &&
      (!e.hero || e.hero === "Spirit Breaker"),
  );
function shop(gold, lives, gear, cards, limited = []) {
  const owned = gear.map(find),
    opener = find("Old Pebble");
  const offers = [
    ...cards.map(([name, cost, parent, effect]) => ({
      entry: find(name),
      cost,
      ...(parent ? { parent } : {}),
      ...(effect ? { effect } : {}),
    })),
    ...limited.map(([name, cost]) => ({
      entry: find(name),
      cost,
      pinnable: false,
    })),
  ];
  const input = {
    catalog,
    book,
    builds: [],
    hero: "Spirit Breaker",
    round: "shop",
    gold,
    goldKnown: true,
    lives,
    livesKnown: true,
    owned: [...owned, opener],
    positions: Object.fromEntries(owned.map((e, i) => ["slot" + i, eid(e)])),
    augments: [],
    inventory: owned.map((e, i) => ({
      host: eid(e),
      slot: "slot" + i,
      name: e.name,
      colors: ["blue"],
      redRims: [false],
      occupied: 0,
      empty: 1,
      bindings: [],
    })),
    context: { stage: "wave", opener: eid(opener) },
    offers,
  };
  const result = plan(input);
  const shown = shopPlan({ ...input, result, opener: "Old Pebble" });
  const steps = (kind) =>
    shown.steps.filter((s) => s.kind === kind).map((s) => s.name);
  return { result, shown, buys: steps("buy"), pins: steps("pin") };
}
const vanguard = [
  ["Glimmer Cape", 1700],
  ["Vanguard", 3150],
  ["Shadow Amulet", 900, "Glimmer Cape"],
  [
    "Ring of Health",
    950,
    "Vanguard",
    "Charge of Darkness · Cooldown -8% / Mana cost -4%",
  ],
  [
    "Vitality Booster",
    2200,
    "Vanguard",
    "Old Pebble · Armor per growth +1 / Movement speed per growth +4",
  ],
];

test("A legendary souvenir augment out of reach is pinned, not traded for Glimmer Cape", () => {
  const { buys, pins } = shop(
    1937,
    1,
    ["Boots of Speed", "Shawl", "Wind Lace"],
    vanguard,
    [["Consecrated Wraps", 2028]],
  );
  assert.deepEqual(pins, ["Pin Vitality Booster"]);
  assert.ok(buys.includes("Ring of Health"));
  assert.ok(!buys.includes("Glimmer Cape"));
});
test("Once in reach, the item that carries it comes before other gear", () => {
  const { buys } = shop(
    2389,
    1,
    ["Boots of Speed", "Shawl", "Wind Lace", "Ring of Health"],
    [
      ["Phase Boots", 851],
      ["Vanguard", 2200],
      ["Blades of Attack", 351, "Phase Boots"],
      ["Chainmail", 500, "Phase Boots"],
      vanguard[4],
    ],
    [["Solar Crest", 2008]],
  );
  assert.equal(buys[0], "Vanguard");
});
test("Armlet with two great augments beats Glimmer Cape", () => {
  const { buys } = shop(
    3344,
    0,
    ["Phase Boots", "Shawl", "Vanguard", "Pelt of the Old Wolf"],
    [
      ["Armlet of Mordiggian", 4401],
      ["Glimmer Cape", 1700],
      ["Consecrated Wraps", 2650],
      [
        "Helm of Iron Will",
        1775,
        "Armlet of Mordiggian",
        "Old Pebble · Base damage per growth +15",
      ],
      [
        "Gloves of Haste",
        1650,
        "Armlet of Mordiggian",
        "Charge of Darkness · Charge bonus speed +250 / Movement speed -16",
      ],
      ["Blades of Attack", 351, "Armlet of Mordiggian"],
      ["Shadow Amulet", 900, "Glimmer Cape"],
      ["Crown", 450, "Consecrated Wraps"],
      [
        "Vitality Booster",
        1500,
        "Consecrated Wraps",
        "Bulldoze · Duration +2.5",
      ],
    ],
  );
  assert.ok(buys.includes("Helm of Iron Will"), buys.join());
  assert.ok(!buys.includes("Glimmer Cape"), buys.join());
});
test("Nothing is saved or pinned for a Limited Time Offer", () => {
  for (const [name, cost] of [
    ["Solar Crest", 2008],
    ["Wind Waker", 5304],
    ["Consecrated Wraps", 2028],
  ]) {
    const { result, shown, pins } = shop(
      cost - 300,
      1,
      ["Boots of Speed", "Shawl"],
      [["Null Talisman", 505]],
      [[name, cost]],
    );
    assert.notEqual(result.target?.entry.name, name);
    assert.deepEqual(pins, []);
    assert.ok(!(shown.bank ?? "").includes(name), shown.bank);
    assert.ok(!result.route?.reserve?.name.includes(name));
  }
});
test("A part's price gives away how rare its augment is", () => {
  for (const [key, price, rarity] of [
    ["vitality_booster", 1000, 0],
    ["vitality_booster", 1500, 2],
    ["vitality_booster", 2200, 4],
    ["ring_of_health", 950, 1],
    ["helm_of_iron_will", 1775, 3],
    ["mithril_hammer", 2184, 4],
    ["blades_of_attack", 351, 0],
  ])
    assert.equal(partRarity(key, price), rarity, key + " " + price);
  assert.equal(partRarity("vitality_booster", 1333), undefined);
});
test("A discounted part is read at every upgrade level of the discount", () => {
  for (const off of [20, 21, 22, 23, 24, 25])
    for (const [key, base] of [
      ["mithril_hammer", 1600],
      ["vitality_booster", 1000],
    ])
      for (const [rarity, extra] of [0, 250, 500, 800, 1200].entries()) {
        const price = Math.round(((base + extra) * (100 - off)) / 100);
        // 2,100 is also the full price of an uncommon hammer. Full price wins.
        if (price === base || price === 2100) continue;
        assert.equal(partRarity(key, price), rarity, [key, off, rarity].join());
      }
});
test("A shop cost penalty is not taken for an augment", () => {
  const offers = (rows) =>
    rows.map(([name, cost]) => ({ entry: find(name), cost }));
  // 1,648 is a plain 1,600 with 3% on top, not a discounted uncommon one.
  assert.equal(partRarity("mithril_hammer", 1648), undefined);
  const taxed = offers([
    ["Mithril Hammer", 1648],
    ["Crown", 464],
    ["Vitality Booster", 1545],
  ]);
  const markup = shopMarkup(taxed);
  assert.equal(markup, 1.03);
  assert.deepEqual(
    taxed.map((o) => partRarity(o.entry.key, o.cost, markup)),
    [0, 0, 2],
  );
  assert.equal(shopMarkup(offers([["Mithril Hammer", 1648]])), 1);
  assert.equal(
    shopMarkup(
      offers([
        ["Vitality Booster", 2200],
        ["Crown", 450],
      ]),
    ),
    1,
  );
});
test("An augment Aegis could not read is pointed out from its price", () => {
  const { result } = shop(
    3344,
    1,
    ["Phase Boots"],
    [
      ["Armlet of Mordiggian", 4401],
      ["Gloves of Haste", 1650, "Armlet of Mordiggian"],
      ["Crown", 450],
    ],
  );
  const text = result.alerts.join(" ");
  assert.match(text, /Gloves of Haste has a legendary augment/);
  assert.doesNotMatch(text, /Crown has/);
});
test("Item Base Stats comes before a plain part early in a run", () => {
  // Only one of them fits the gold, and only two items are equipped.
  const { result, buys } = shop(
    1300,
    2,
    ["Boots of Speed", "Shawl"],
    [
      ["Item Base Stats", 990, , "Stat and passive bonuses +50%"],
      ["Point Booster", 1200],
      ["Null Talisman", 505],
    ],
  );
  assert.equal(result.ranked[0].entry.name, "Item Base Stats");
  assert.equal(buys[0], "Item Base Stats", buys.join());
});
test("A higher shop price is a penalty although it has a plus sign", () => {
  const roll = readRoll("Shop item cost +2%");
  assert.equal(roll.upside, 0);
  assert.equal(roll.downside, 1);
});

test("An early pin names the part, not the far-off item around it", () => {
  const card = [
    ["Monkey King Bar", 4766],
    [
      "Quarterstaff",
      1150,
      "Monkey King Bar",
      "Charge of Darkness · Cooldown -8% / Mana cost -4%",
    ],
    ["Demon Edge", 1716, "Monkey King Bar"],
  ];
  const { shown, pins } = shop(404, 3, ["Boots of Speed"], card);
  assert.deepEqual(pins, ["Pin Quarterstaff"]);
  assert.doesNotMatch(shown.headline, /Monkey King Bar/);
  assert.match(
    shown.steps.find((x) => x.kind === "pin").note,
    /Pin the Monkey King Bar card it is on/,
  );
});
