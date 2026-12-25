import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { signature, Stability, syncBuild, useOffers } from "../src/autofill.ts";
import { specials } from "../src/context.ts";
import { fresh, record, restoreDraft } from "../src/run.ts";

const library = new Map(
  ["dota", "midway"].flatMap((collection) =>
    JSON.parse(
      readFileSync(
        new URL(
          "../reference/" + collection + "/catalog.json",
          import.meta.url,
        ),
      ),
    ).map((e) => [[collection, e.kind, e.key].join("/"), { ...e, collection }]),
  ),
);
for (const e of specials([...library.values()]))
  library.set([e.collection, e.kind, e.key].join("/"), e);
const hero = "Hoodwink";
const id = "dota/item/energy_booster";
const parentId = "dota/item/soul_booster";
const promo = "midway/item/wraith_band";
const ability = "midway/ability/hoodwink_acorn_shot";
const life = "midway/item/dark_carnival_life_pickup";
const effect = "Acorn Shot · Bounce count +1 / Mana -30";
const parent = "Soul Booster";
const pin = {
  id,
  name: "Energy Booster",
  parent,
  parentId,
  cost: 1050,
  effect,
  reason: "Acorn Shot",
  shortfall: 79,
  afterBuys: 79,
};
const board = (changes = {}) => ({
  round: "shop",
  warnings: [],
  reliable: true,
  offers: [
    { id, price: 1050, effect, parent, confidence: 1, ...changes },
    { id: parentId, price: 3750, confidence: 1 },
    { id: promo, price: 394, pinnable: false, confidence: 1 },
  ],
});
const draft = useOffers({ ...fresh(hero), pin, gold: "971" }, board());
const restore = (d) => restoreDraft(JSON.stringify(d), hero, library);

test("Every shop refresh replaces card metadata, prices and effects, preserving only the tracked quote", () => {
  assert.deepEqual(draft.cards, {
    [id]: { parent },
    [promo]: { pinnable: false },
  });
  const next = useOffers(draft, {
    round: "shop",
    offers: [{ id, price: 800 }, { id: promo }],
  });
  assert.deepEqual(next.cards, {});
  assert.deepEqual(next.effects, {});
  assert.deepEqual(next.prices, { [id]: "800", [promo]: "" });
  assert.deepEqual(next.pin, pin);
  assert.equal(draft.prices[id], "1050");
  assert.equal(draft.effects[id], effect);
  assert.equal(
    useOffers(next, { round: "shop", offers: [{ id }, { id }] }),
    next,
  );
});

test("Parent, price, effect and pin eligibility each need fresh frame confirmation", () => {
  const first = board();
  assert.equal(
    signature(first),
    signature({ ...first, offers: [...first.offers].reverse() }),
  );
  for (const change of [
    { parent: "Lotus Orb" },
    { price: 1060 },
    { effect: "Mana -30" },
    { pinnable: false },
  ]) {
    const s = new Stability();
    assert.equal(s.step(first), "confirming");
    assert.equal(s.step(first), "apply");
    // A changed price withdraws the advice. A smaller change keeps it on
    // screen until the second frame.
    assert.equal(
      s.step(board(change)),
      change.price ? "confirming" : "updating",
    );
    assert.equal(s.step(board(change)), "apply");
    assert.equal(s.step(board(change)), "unchanged");
  }
  assert.equal(new Stability().step(board({ price: undefined })), "review");
});

test("A completed purchase clears only the matching pin and removes consumed cards", () => {
  assert.equal(record(draft, id, library), draft);
  const unrelated = record(draft, promo, library);
  assert.equal(unrelated.gold, "577");
  assert.equal(unrelated.pin, pin);
  assert.deepEqual(unrelated.cards, { [id]: { parent } });
  for (const bought of [id, parentId]) {
    const result = record({ ...draft, gold: "4000" }, bought, library);
    assert.equal(result.pin, undefined);
    assert.deepEqual(result.cards, { [promo]: { pinnable: false } });
    assert.equal(result.items.includes(id), false);
    assert.equal(result.prices[id], undefined);
    assert.equal(result.effects[id], undefined);
    assert.equal(result.gear.includes(bought), true);
    assert.equal(draft.effects[id], effect);
    assert.equal(draft.cards[id].parent, parent);
  }
});

test("GSI accepts the tracked item or completed parent, never a gold drop or an unrelated packet", () => {
  const live = { active: true, hero, gold: 100, partialGear: [promo] };
  assert.equal(syncBuild(draft, live).pin, pin);
  for (const packet of [{ hero: "Axe" }, { active: false }]) {
    assert.equal(syncBuild(draft, { ...live, gear: [id], ...packet }), draft);
  }
  for (const gear of [[id], [parentId]]) {
    assert.equal(syncBuild(draft, { ...live, gear }).pin, undefined);
    assert.equal(
      syncBuild(draft, { ...live, partialGear: gear }).pin,
      undefined,
    );
  }
  assert.equal(draft.pin, pin);
});

test("Reload verifies the catalog, card ownership and hero before restoring a tracked quote", () => {
  const clean = restore({
    ...draft,
    pin: { ...pin, name: "stale name" },
    cards: {
      ...draft.cards,
      [life]: { parent },
      [parentId]: { parent: " ".repeat(150) },
    },
  });
  assert.deepEqual(clean.cards, draft.cards);
  assert.deepEqual(clean.pin, {
    ...pin,
    reason: "Confirm this card in Dota.",
    shortfall: 0,
    afterBuys: 0,
  });
  assert.deepEqual(restore({ ...draft, hero: "Axe" }), fresh(hero));
  for (const gear of [[id], [parentId]])
    assert.equal(restore({ ...draft, gear }).pin, undefined);
  for (const bad of [
    { id: life },
    { id: "midway/ability/lina_laguna_blade" },
    { parentId: promo },
    { parentId: "unknown" },
    { cost: 0 },
    { cost: 1.5 },
    { cost: "1050" },
    { effect: "" },
    { effect: "x".repeat(141) },
  ])
    assert.equal(restore({ ...draft, pin: { ...pin, ...bad } }).pin, undefined);
});

test("A paid ability pin survives ordinary inventory updates and retires on recorded purchase", () => {
  const bonus = "Bounce count +3";
  const offer = { id: ability, price: 1584, effect: bonus };
  const abilityPin = {
    ...pin,
    id: ability,
    name: "Acorn Shot",
    cost: 1584,
    effect: bonus,
    parent: undefined,
    parentId: undefined,
  };
  const tracked = restore(
    useOffers(
      { ...fresh(hero), gold: "1584", pin: abilityPin },
      { round: "shop", offers: [offer] },
    ),
  );
  const synced = syncBuild(tracked, { active: true, hero, gear: [id] });
  assert.equal(synced.pin.id, ability);
  const after = record(synced, ability, library);
  assert.equal(after.pin, undefined);
  assert.equal(after.gold, "0");
  assert.deepEqual(after.augments, ["Acorn Shot · " + bonus]);
});

test("The opening souvenir and a later paid augment have independent ledger entries", () => {
  const opener = "midway/souvenir/dark_carnival_relic_seed_repeater";
  const upgrade = "midway/upgrade/relic_dark_carnival_relic_seed_repeater";
  const choice = useOffers(fresh(hero), {
    round: "souvenir",
    offers: [{ id: opener }],
  });
  const opened = record(choice, opener, library);
  assert.equal(opened.context.opener, opener);
  const roll = "Acorn shot chance +9%";
  const shop = useOffers(
    {
      ...opened,
      gold: "1584",
      pin: {
        id: upgrade,
        name: "Seed Repeater augment",
        effect: roll,
        cost: 1584,
      },
    },
    { round: "shop", offers: [{ id: upgrade, price: 1584, effect: roll }] },
  );
  const restored = restore(shop);
  assert.equal(restored.pin.id, upgrade);
  const after = record(restored, upgrade, library);
  assert.equal(after.pin, undefined);
  assert.equal(after.context.opener, opener);
  assert.deepEqual(after.souvenirs, [opener]);
  assert.deepEqual(after.augments, ["Seed Repeater augment · " + roll]);
  assert.equal(after.gold, "0");
});
