// One build per run: what the shops ask for has to follow from the first
// souvenir and the player's own augments, at a price the run can reach.
import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../src/shop.ts";
import { eid } from "../src/context.ts";
import { boughtAugments } from "../src/run-review.ts";
import { openingLines } from "../src/souvenir.ts";
import { buildAhead, buildOf } from "../src/build-path.ts";
import { loadCatalog } from "../scripts/plans/catalog.mjs";
import { loadBook } from "../scripts/plans/shops.mjs";

const catalog = loadCatalog(),
  book = loadBook();
const find = (name, hero) =>
  catalog.find(
    (e) => e.name === name && e.kind !== "hero" && (!e.hero || e.hero === hero),
  );
// The kind of cards the Gyrocopter run of 2026-12-24 was offered early on.
const early = [
  ["Monkey King Bar", 5250],
  ["Fluffy Hat", 250],
  ["Broadsword", 1000],
  ["Dragon Lance", 1900],
  ["Rocket Barrage", 990, "Radius +75"],
  ["Flak Cannon", 1100, "Max attacks +4"],
];
const gyro = (gold, more = {}, offers = early) => {
  const opener = find("Strygwyr's Tooth", "Gyrocopter");
  return plan({
    catalog,
    book,
    hero: "Gyrocopter",
    round: "shop",
    gold,
    goldKnown: true,
    lives: 2,
    livesKnown: true,
    owned: [opener],
    context: { stage: "wave", opener: eid(opener) },
    offers: offers.map(([name, cost, effect]) => ({
      entry: find(name, "Gyrocopter"),
      cost,
      effect,
    })),
    ...more,
  });
};
const score = (r, name) => r.ranked.find((x) => x.entry.name === name).score;

test("An early shop asks for something in reach, never a 5,250 gold item", () => {
  for (const gold of [264, 800, 1500]) {
    const r = gyro(gold);
    const aims = [r.target?.entry.name, r.route?.pin?.name];
    assert.ok(!aims.includes("Monkey King Bar"), gold + " " + aims);
    if (r.target) assert.ok(r.target.cost <= gold + 1200);
  }
});
test("Augments follow the build of the first souvenir", () => {
  const r = gyro(1500);
  assert.equal(r.picks[0].entry.name, "Flak Cannon");
  assert.ok(score(r, "Flak Cannon") > score(r, "Rocket Barrage") + 30);
});
test("Two augments for another ability switch the build, one stray doesn't", () => {
  const barrage = [
    "Rocket Barrage · Radius +75",
    "Rocket Barrage · Rockets per second +3",
  ];
  const napalm = (bought) => buildOf("Gyrocopter", "Napalm Array", [], bought);
  assert.equal(napalm(barrage.slice(0, 1)).ability, "Flak Cannon");
  assert.equal(napalm(barrage).ability, "Rocket Barrage");
  const r = gyro(1500, { bought: barrage });
  assert.ok(score(r, "Rocket Barrage") > score(r, "Flak Cannon"));
});
test("The goals stay the same when only the cards change", () => {
  const goals = (r) => r.route.goals.map((g) => g.name).sort();
  const other = gyro(1500, {}, [
    ["Eaglesong", 2800],
    ["Orb of Frost", 250, "Rocket Barrage · Radius +75"],
    ["Helm of Iron Will", 975],
  ]);
  assert.deepEqual(goals(other), goals(gyro(1500)));
});
test("A hero's own souvenir wins a close call and loses a clear one", () => {
  const open = (own, shared) => {
    const row = (opener, wins) => ({
      hero: "Gyrocopter",
      opener,
      wins,
      losses: 10000 - wins,
      late: 0,
      rolls: [],
    });
    return plan({
      catalog,
      book: {
        ...book,
        cohorts: [row("Napalm Array", own), row("Old Pebble", shared)],
      },
      hero: "Gyrocopter",
      round: "souvenir",
      gold: 0,
      lives: 0,
      owned: [],
      offers: ["Old Pebble", "Napalm Array"].map((n) => ({
        entry: find(n, "Gyrocopter"),
        cost: 0,
      })),
    });
  };
  const close = open(3200, 3400),
    clear = open(3200, 3900);
  assert.equal(close.picks[0].entry.name, "Napalm Array");
  assert.equal(clear.picks[0].entry.name, "Old Pebble");
  assert.deepEqual(
    clear.ranked.map((r) => r.opening.rank),
    [1, 2],
  );
  const second = close.ranked.find((r) => r.entry.name === "Old Pebble");
  assert.match(openingLines(second.opening).join(". "), /^34% won.*Shared/);
});
test("Every hero has a build, augments to look for and gear", () => {
  for (const hero of new Set(book.cohorts.map((c) => c.hero))) {
    const cohorts = book.cohorts.filter((c) => c.hero === hero);
    const labels = new Map(
      cohorts.flatMap((c) => c.rolls.map((r) => [r.key, r.label])),
    );
    for (const { opener } of cohorts) {
      const ahead = buildAhead(hero, opener, labels);
      assert.ok(ahead?.ability, hero + " " + opener);
      assert.ok(ahead.augments.length, hero + " " + ahead.ability);
      assert.ok(ahead.gear.length, hero + " " + ahead.ability);
    }
  }
});
test("Bought augments come from ability cards and from gear that brings one", () => {
  const buy = (id, name, effect) => ({
    at: 0,
    cost: 1,
    as: "own",
    id,
    name,
    effect,
  });
  assert.deepEqual(
    boughtAugments([
      {
        buys: [
          buy("midway/ability/x", "Flak Cannon", "Max attacks +4"),
          buy("midway/item/blade", "Broadsword"),
          { at: 0, cost: 500, as: "unknown" },
        ],
      },
      {
        buys: [
          buy(
            "midway/item/frost",
            "Orb of Frost",
            "Rocket Barrage · Radius +75",
          ),
        ],
      },
    ]),
    ["Flak Cannon · Max attacks +4", "Rocket Barrage · Radius +75"],
  );
});
