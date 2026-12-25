import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  augmentWorth,
  nextIncome,
  outlook,
  runPlanner,
  shopRound,
  shopRounds,
} from "../src/run-plan.ts";
import { rollKey } from "../src/augment.ts";
import { plan } from "../src/shop.ts";
import { loadCatalog } from "../scripts/plans/catalog.mjs";

const model = JSON.parse(readFileSync("src/run-model.json", "utf8"));
const catalog = loadCatalog();
const find = (kind, key) => {
  const all = catalog.filter((e) => e.kind === kind && e.key === key);
  const e = all.find((x) => x.collection === "midway") ?? all[0];
  assert.ok(e, key);
  return e;
};
const run = {
  hero: "Hoodwink",
  round: 7,
  gold: 2742,
  owned: ["wraith_band", "power_treads"],
};
const cards = [
  { key: "solar_crest", cost: 2008 },
  { key: "pers", cost: 2400 },
  { key: "ultimate_scepter", cost: 3276 },
];

test("Every hero has values and every shop has an income", () => {
  const heroes = catalog.filter(
    (e) => e.collection === "midway" && e.kind === "hero",
  );
  assert.equal(heroes.length, 31);
  for (const h of heroes) assert.ok(model.heroes[h.name], h.name);
  for (const r of shopRounds.slice(0, -1)) assert.ok(nextIncome(r) > 500);
  assert.equal(nextIncome(13), 0);
});

test("The level and the stage tell which shop this is", () => {
  assert.equal(shopRound(3, "wave"), 1);
  assert.equal(shopRound(15, "boss"), 8);
  assert.equal(shopRound(6, "boss"), 3);
  assert.equal(shopRound(20, "final"), 13);
  assert.equal(shopRound(undefined, "wave"), undefined);
});

test("The same shop always gives the same plan, within the gold", () => {
  const a = outlook(run, cards);
  assert.deepEqual([...a], [...outlook(run, cards)]);
  const cost = cards.reduce((n, c) => n + (a.get(c.key).buy ? c.cost : 0), 0);
  assert.ok(cost <= run.gold);
  assert.ok(!a.get("ultimate_scepter").buy);
});

test("A limited offer is never kept for later", () => {
  for (const gold of [100, 1500, 3000]) {
    const a = outlook(
      { ...run, gold },
      cards.map((c) => ({ ...c, pinnable: false })),
    );
    assert.ok([...a.values()].every((v) => !v.hold));
  }
});

test("Nothing is kept for later that fits and can be paid for now", () => {
  const p = runPlanner(model);
  const a = outlook(run, cards);
  const bought = cards.filter((c) => a.get(c.key).buy);
  const left = run.gold - bought.reduce((n, c) => n + c.cost, 0);
  for (const c of cards) if (a.get(c.key).hold) assert.ok(c.cost > left);
  assert.ok(p.price(p.id("solar_crest"), []) > 0);
});

test("Augments for the first souvenir get their gold before any item", () => {
  const p = plan({
    hero: "Dawnbreaker",
    round: "shop",
    gold: 1446,
    lives: 1,
    livesKnown: true,
    owned: [
      find("item", "boots"),
      find("souvenir", "dark_carnival_relic_gleaming_hammer"),
    ],
    offers: [
      {
        entry: find("ability", "dawnbreaker_solar_guardian"),
        effect: "Damage per pulse +40 / Heal per pulse +50",
        cost: 990,
      },
      { entry: find("item", "blade_of_alacrity"), cost: 1000 },
      { entry: find("item", "boots_of_elves"), cost: 450 },
    ],
    context: {
      stage: "wave",
      opener: "midway/souvenir/dark_carnival_relic_gleaming_hammer",
    },
    stats: { level: 4 },
    catalog,
  });
  const picked = p.picks.map((r) => r.entry.name);
  assert.ok(picked.includes("Solar Guardian"), picked.join());
  const spent = p.picks.reduce((n, r) => n + r.cost * (r.quantity ?? 1), 0);
  assert.equal(spent + p.remaining, 1446);
});

test("Gold is not scattered over loose parts, unless one feeds the build", () => {
  const input = {
    hero: "Spirit Breaker",
    round: "shop",
    gold: 5200,
    lives: 2,
    livesKnown: true,
    owned: [
      find("item", "boots"),
      find("souvenir", "dark_carnival_relic_old_pebble"),
    ],
    context: {
      stage: "wave",
      opener: "midway/souvenir/dark_carnival_relic_old_pebble",
    },
    stats: { level: 14 },
    catalog,
  };
  const parts = [
    ["chainmail", 500],
    ["buckler", 425],
    ["vitality_booster", 1000],
    ["helm_of_iron_will", 975],
    ["energy_booster", 800],
  ];
  const offers = [
    { entry: find("item", "crimson_guard"), cost: 3100 },
    { entry: find("item", "soul_booster"), cost: 3000 },
    ...parts.map(([key, cost]) => ({
      entry: find("item", key),
      cost,
      parent: find("item", "crimson_guard").name,
    })),
  ];
  const bought = (offers, more) =>
    plan({ ...input, ...more, offers })
      .picks.map((r) => r.entry.key)
      .filter((k) => parts.some((p) => p[0] === k));
  assert.deepEqual(bought(offers), []);
  // A lot of gold and empty slots still get a real purchase.
  assert.ok(plan({ ...input, offers }).picks.length);
  // A clean roll for the first souvenir is the reason a part needs.
  const seed = find("souvenir", "dark_carnival_relic_seed_repeater");
  const fed = (effect) =>
    plan({
      ...input,
      hero: "Hoodwink",
      gold: 1400,
      owned: [find("item", "boots"), seed],
      context: { stage: "wave", opener: "midway/souvenir/" + seed.key },
      offers: [
        { entry: find("item", "crimson_guard"), cost: 3100 },
        { entry: find("item", "void_stone"), cost: 700, effect },
      ],
    }).picks.some((r) => r.entry.key === "void_stone");
  assert.equal(fed("Acorn Shot · Bounce count +2"), true);
  assert.equal(fed(undefined), false);
});

test("Without a level or with public games off, the shop is planned as before", () => {
  const input = {
    hero: "Hoodwink",
    round: "shop",
    gold: 3000,
    lives: 2,
    owned: [find("item", "power_treads")],
    offers: [{ entry: find("item", "pipe"), cost: 1700 }],
    catalog,
  };
  const reasons = (more) =>
    plan({ ...input, ...more }).ranked[0].reasons.join(" ");
  assert.doesNotMatch(
    reasons({ context: { stage: "wave" } }),
    /rest of the run/,
  );
  assert.doesNotMatch(
    reasons({
      context: { stage: "wave", community: false },
      stats: { level: 12 },
    }),
    /rest of the run/,
  );
});

test("An augment is worth more beside a first souvenir that uses it", () => {
  const relic = (k) => "dark_carnival_relic_" + k;
  const worth = (key, opener, held = 0) =>
    augmentWorth({ key, rarity: 2 }, relic(opener), held);
  const pulse = "dawnbreaker_solar_guardian_pulse";
  assert.ok(worth(pulse, "pulsar_explosion") > worth(pulse, "old_pebble") + 1);
  // Two on the same ability make a third one better.
  assert.ok(
    worth(pulse, "pulsar_explosion", 2) > worth(pulse, "pulsar_explosion"),
  );
  // Only offered to heroes with a Shard, so it could not be measured.
  assert.equal(
    worth("hoodwink_hunters_boomerang_damage_spell_amp", "seed_repeater"),
    undefined,
  );
});

test("Augments are recognised by what the shop prints", () => {
  const book = JSON.parse(readFileSync("public/intelligence.json", "utf8"));
  const key = (hero, effect, name) => rollKey(book, hero, effect, name);
  assert.equal(
    key("Hoodwink", "Bounce count +3", "Acorn Shot"),
    "hoodwink_acorn_shot_bounce_count",
  );
  assert.equal(
    key("Hoodwink", "Acorn Shot · Cooldown / Mana cost"),
    "hoodwink_acorn_shot_AbilityCooldown_AbilityManaCost",
  );
  // A penalty beside it does not change which one it is.
  assert.equal(
    key("Hoodwink", "Bushwhack · Total damage +190 / Intelligence -6"),
    "hoodwink_bushwack_total_damage",
  );
  // A shortened label is fine when only one augment can be meant.
  assert.equal(
    key("Spirit Breaker", "Nether Strike · Cast range +100"),
    "spirit_breaker_nether_strike_AbilityCastRange",
  );
  assert.equal(key("Spirit Breaker", "Damage +5", "Greater Bash"), undefined);
  assert.equal(key("Hoodwink", "Strength -12", "Band"), undefined);
});

test("A loose augment competes with items for the same gold", () => {
  const shop = (bonus) =>
    outlook({ ...run, gold: 2500 }, [
      { key: "pers", cost: 2400 },
      { key: "a|x", cost: 990, bonus, loose: true },
    ]).get("a|x").buy;
  assert.equal(shop(6), true);
  assert.equal(shop(-3), false);
});

test("A whole shop is planned well inside a second", () => {
  outlook(run, cards);
  const began = performance.now();
  for (let i = 0; i < 5; i++) outlook(run, cards, i);
  assert.ok((performance.now() - began) / 5 < 500);
});
