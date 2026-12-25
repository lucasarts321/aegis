import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan } from "../src/shop.ts";
import { specials, eid } from "../src/context.ts";
import { fresh, record, restoreDraft } from "../src/run.ts";
import { useOffers, clearAutomaticOffers } from "../src/autofill.ts";

const catalog = JSON.parse(
  readFileSync("reference/midway/catalog.json", "utf8"),
).map((e) => ({ ...e, collection: "midway" }));
catalog.push(...specials(catalog));
const get = (name) =>
  catalog.find(
    (e) => e.name === name && ["souvenir", "upgrade"].includes(e.kind),
  );
const offer = (name, effect) => ({ entry: get(name), cost: 0, effect });
const rare = "Rare souvenir augment";
const hammer = get("Gleaming Hammer");
const old = "Old Pebble",
  snow = "Snowball from Cobalt";
const board = [
  offer(old, "Intelligence -6"),
  offer(snow, "Max health -7%"),
  offer(rare, "Agility -3"),
];
const decide = (patch = {}) =>
  plan({
    catalog,
    hero: "Dawnbreaker",
    round: "souvenir",
    owned: [hammer],
    lives: 2,
    gold: 760,
    offers: board,
    context: { role: "tank", opener: eid(hammer) },
    ...patch,
  });
const find = (p, name) => p.ranked.find((r) => r.entry.name === name);

test("Free card losses survive a restored choice, never a second board or the unrevealed roll", () => {
  const index = new Map(catalog.map((e) => [eid(e), e]));
  const draft = {
    ...fresh("Dawnbreaker"),
    souvenirs: [eid(hammer)],
    gold: "2461",
    effects: {},
  };
  const reward = useOffers(draft, {
    round: "souvenir",
    offers: board.map((o) => ({ id: eid(o.entry), effect: o.effect })),
  });
  const restored = restoreDraft(JSON.stringify(reward), draft.hero, index);
  assert.deepEqual(restored.choiceEffects, reward.choiceEffects);
  assert.deepEqual(restored.effects, {});
  const token = eid(get(rare));
  assert.equal(restored.choiceEffects[token], "Agility -3");
  const logged = record(restored, token, index);
  assert.equal(logged.choiceEffects, undefined);
  assert.equal(logged.gold, "2461");
  assert.deepEqual(logged.augments, [rare]);
  assert.deepEqual(logged.souvenirs, draft.souvenirs);
  assert.equal(
    clearAutomaticOffers(restored, false, true).choiceEffects,
    undefined,
  );
  assert.deepEqual(
    useOffers(restored, { round: "souvenir", offers: [{ id: token }] })
      .choiceEffects,
    {},
  );
});

test("Crumpy keeps each signed cost on its own reward without claiming a future augment", () => {
  const result = decide();
  const noLoss = decide({
    offers: board.map(({ entry }) => ({ entry, cost: 0 })),
  });
  for (const { entry, effect } of board) {
    const row = find(result, entry.name);
    assert.equal(row.effect, effect);
    assert.ok(row.reasons[0].includes(effect));
    assert.ok(row.score < find(noLoss, entry.name).score);
    assert.equal(row.cost, 0);
  }
  assert.equal(result.remaining, 760);
  assert.equal(result.picks[0].entry.name, rare);
  assert.match(result.picks[0].reasons[0], /unknown/);
  assert.match(result.picks[0].reasons[1], /Gleaming Hammer/);
  assert.deepEqual(decide({ offers: board.toReversed() }).picks, result.picks);
});

test("Frontline pressure and the last life increase the weight of the same health loss", () => {
  const score = (role, lives) =>
    find(decide({ context: { role }, lives }), snow).score;
  assert.ok(score("tank", 2) < score("boss", 2));
  assert.ok(score("tank", 0) < score("tank", 2));
  assert.match(find(decide({ lives: 0 }), snow).reasons[0], /no spare lives/);
});

test("A large penalty can reverse the order without making an unavailable reward eligible", () => {
  const offers = [offer(old), offer(snow)];
  const a = decide({ offers }).picks[0].entry.name;
  const b = decide({
    offers: offers.map((o) =>
      o.entry.name === a ? { ...o, effect: "Max health -10%" } : o,
    ),
  });
  assert.notEqual(b.picks[0].entry.name, a);
  assert.equal(find(decide({ owned: [] }), rare).score, 0);
  assert.equal(find(decide({ owned: [hammer, get(snow)] }), snow).score, 0);
  assert.equal(
    decide({ owned: [], offers: [offer(rare, "Agility -3")] }).picks.length,
    0,
  );
});
