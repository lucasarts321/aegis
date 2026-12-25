import test from "node:test";
import assert from "node:assert/strict";
import { fresh } from "../src/run.ts";
import {
  clearAutomaticOffers,
  syncBuild,
  useOffers,
  Stability,
} from "../src/autofill.ts";

const hero = "Hoodwink";
const boots = "midway/item/boots";
const gloves = "dota/item/gloves";
const treads = "midway/item/power_treads";
const ability = "midway/ability/hoodwink_acorn_shot_dc";
const token = "midway/souvenir/example";
const draft = { ...fresh(hero), gear: [boots, ability], gold: "100" };
const live = {
  hero,
  active: true,
  unknown: [],
  gold: 0,
  partialGear: [gloves],
};
const shop = {
  round: "shop",
  reliable: true,
  warnings: [],
  offers: [
    { id: boots, price: 550, confidence: 1 },
    { id: gloves, price: 450, confidence: 0.94 },
  ],
};
const none = { round: "unknown", reliable: false, warnings: [], offers: [] };

test("live zero and partial gear merge without destroying manual data", () => {
  const result = syncBuild(draft, live);
  assert.equal(result.gold, "0");
  assert.deepEqual(result.gear, [boots, ability, gloves]);
  assert.equal(syncBuild(result, { ...live }, live), result);
  const next = syncBuild(
    result,
    {
      ...live,
      partialGear: undefined,
      gear: [treads],
      lives: 0,
      souvenirs: [token],
    },
    live,
  );
  assert.deepEqual(next.gear, [ability, treads]);
  assert.deepEqual(next.souvenirs, [token]);
  assert.deepEqual(syncBuild(next, { ...live, gear: [], souvenirs: [] }).gear, [
    ability,
  ]);
  assert.deepEqual(
    syncBuild(next, { ...live, gear: [], souvenirs: [] }).souvenirs,
    [token],
  );
});
test("a dropped gold field cannot keep a stale budget", () => {
  const missing = { ...live, gold: undefined };
  assert.equal(syncBuild(draft, missing, live).gold, "");
  assert.equal(syncBuild(draft, missing, missing).gold, draft.gold);
});
test("Hoodwink upgrade consumes only vanished known ingredients even with partial slots", () => {
  const egg = "midway/item/dark_carnival_fragile_egg",
    band = "midway/item/wraith_band";
  const before = { ...live, partialGear: [egg, gloves, band, boots] };
  const observed = syncBuild(draft, before);
  const after = { ...live, partialGear: [band, treads] };
  assert.deepEqual(syncBuild(observed, after, before).gear, [
    ability,
    egg,
    band,
    treads,
  ]);
  assert(
    syncBuild(
      observed,
      { ...live, partialGear: [band, treads, gloves] },
      before,
    ).gear.includes(gloves),
  );
  assert(
    syncBuild(observed, { ...live, partialGear: [band] }, before).gear.includes(
      boots,
    ),
  );
});
test("partial packets retire a replaced or explicitly empty slot but keep moves and manual augments", () => {
  const first = {
    ...live,
    partialGear: [boots, gloves],
    positions: { 3: boots, 5: gloves },
  };
  const start = syncBuild(draft, first);
  const second = { ...live, partialGear: [gloves], positions: { 5: gloves } };
  const gap = syncBuild(start, second, first);
  assert(gap.gear.includes(boots));
  const replacement = {
    ...live,
    partialGear: [treads],
    positions: { 3: treads, 5: "" },
  };
  assert.deepEqual(syncBuild(gap, replacement, second).gear, [ability, treads]);
  const moved = {
    ...live,
    partialGear: [boots, gloves],
    positions: { 5: boots, 3: gloves },
  };
  assert.deepEqual(syncBuild(start, moved, first).gear, start.gear);
  const emptied = { ...live, partialGear: undefined, positions: { 3: "" } };
  assert.deepEqual(syncBuild(start, emptied, first).gear, [ability, gloves]);
});
test("ignore stale, sample and wrong hero signals, preserve corrections until signal changes", () => {
  const sample = { ...draft, sample: true };
  assert.equal(syncBuild(sample, live), sample);
  assert.equal(syncBuild(draft, { ...live, active: false }), draft);
  assert.equal(syncBuild(draft, { ...live, hero: "Lina" }), draft);
  assert.equal(syncBuild(draft, live, live), draft);
  assert.equal(syncBuild(draft, { ...live, gold: 1 }, live).gold, "1");
});
test("offer import preserves other stage, zero prices, and leaves missing prices blank", () => {
  const s = useOffers(draft, {
    ...shop,
    offers: [{ id: boots, price: 0 }, { id: gloves }],
  });
  assert.deepEqual(s.prices, { [boots]: "0", [gloves]: "" });
  const t = useOffers(s, { round: "souvenir", offers: [{ id: token }] });
  assert.deepEqual(t.choices, [token]);
  assert.deepEqual(t.items, s.items);
  assert.equal(t.gold, draft.gold);
  assert.equal(useOffers(s, none), s);
  assert.equal(
    useOffers(s, { ...shop, offers: [{ id: boots }, { id: boots }] }),
    s,
  );
});
test("two consistent safe frames required, order independent, no repeat until exit", () => {
  const gate = new Stability();
  assert.equal(gate.step(shop), "confirming");
  gate.interrupt();
  assert.equal(gate.step(shop), "confirming");
  assert.equal(
    gate.step({ ...shop, offers: shop.offers.toReversed() }),
    "apply",
  );
  assert.equal(gate.step(shop), "unchanged");
  assert.equal(gate.step(none), "waiting");
  assert.equal(gate.step(shop), "unchanged");
  assert.equal(gate.step(none), "waiting");
  assert.equal(gate.step(none), "left");
  assert.equal(gate.step(shop), "confirming");
});
test("warnings, missing quotes and uncertain scans stay in review", () => {
  for (const bad of [
    { ...shop, reliable: false },
    { ...shop, warnings: ["Check"] },
    { ...shop, offers: [{ id: boots, confidence: 1 }] },
    { ...shop, offers: [{ id: boots, confidence: 0.78, price: 550 }] },
  ]) {
    const gate = new Stability();
    assert.equal(gate.step(bad), "review");
    assert.equal(gate.step(bad), "review");
    gate.skip(bad);
    assert.equal(gate.step(bad), "unchanged");
  }
});

test("Leaving automatic souvenirs clears the prompt without equipping the recommendation", () => {
  const selected = useOffers(draft, {
    round: "souvenir",
    offers: [{ id: token }],
  });
  const ended = clearAutomaticOffers(selected, false, true);
  assert.equal(ended.round, "shop");
  assert.deepEqual(ended.choices, []);
  assert.deepEqual(ended.souvenirs, []);
  assert.deepEqual(ended.gear, draft.gear);
  assert.equal(ended.gold, draft.gold);
});
test("Automatic expiry clears prices and metadata without reviving a dormant manual basket", () => {
  const basket = {
    ...useOffers(draft, shop),
    cards: { [boots]: { pinnable: false } },
    effects: { [boots]: "Bonus damage +90" },
  };
  const offered = useOffers(basket, {
    round: "souvenir",
    offers: [{ id: token }],
  });
  const manual = clearAutomaticOffers(offered, false, true);
  assert.equal(manual.round, "souvenir");
  assert.deepEqual(manual.choices, []);
  assert.deepEqual(manual.items, basket.items);
  assert.deepEqual(manual.prices, basket.prices);
  assert.equal(clearAutomaticOffers(offered, false, false), offered);
  const ended = clearAutomaticOffers(offered, true, true);
  assert.equal(ended.round, "shop");
  assert.deepEqual(ended.items, []);
  assert.deepEqual(ended.choices, []);
  assert.deepEqual(ended.prices, {});
  assert.deepEqual(ended.cards, {});
  assert.deepEqual(ended.effects, {});
});
test("a purchase or a small re-read keeps the plan of the same shop", () => {
  const board = (changes = {}, extra = {}) => ({
    round: "shop",
    reliable: true,
    warnings: [],
    offers: Object.entries({
      whole: 2000,
      part: 500,
      a: 100,
      b: 200,
      c: 300,
      d: 400,
      e: 600,
      ...changes,
    })
      .filter(([, price]) => price !== null)
      .map(([id, price]) => ({ id, price, confidence: 1 })),
    ...extra,
  });
  const open = () => {
    const gate = new Stability();
    gate.step(board());
    assert.equal(gate.step(board()), "apply");
    return gate;
  };
  // Buying a part removes it and lowers the total of its item.
  let gate = open();
  const bought = board({ part: null, whole: 1500 });
  assert.equal(gate.step(bought), "updating");
  assert.equal(gate.step(bought), "apply");
  assert.equal(gate.step(bought), "unchanged");
  // One odd frame between two good ones changes nothing.
  gate = open();
  assert.equal(
    gate.step(board({}, { other: ["Special augment"] })),
    "updating",
  );
  assert.equal(gate.step(board()), "unchanged");
  assert.equal(
    gate.step(board({}, { other: ["Special augment"] })),
    "updating",
  );
  // A single poor frame is forgiven once, a second one is not.
  gate = open();
  const poor = board({ part: undefined }, { warnings: ["Check"], f: 1 });
  poor.offers.push({ id: "f", price: 700, confidence: 1 });
  poor.offers.push({ id: "g", price: 700, confidence: 1 });
  assert.equal(gate.step(poor), "updating");
  assert.equal(gate.step(poor), "review");
  // Higher prices and rerolled boards withdraw the advice at once.
  assert.equal(open().step(board({ a: 150 })), "confirming");
  assert.equal(
    open().step(
      board({ a: null, b: null, c: null, d: null, x: 1, y: 2, z: 3 }),
    ),
    "confirming",
  );
});
