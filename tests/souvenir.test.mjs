import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan } from "../src/shop.ts";
import { specials, eid } from "../src/context.ts";
const catalog = JSON.parse(
  readFileSync("reference/midway/catalog.json", "utf8"),
).map((e) => ({ ...e, collection: "midway" }));
catalog.push(...specials(catalog));
const entry = (n) =>
  catalog.find((x) => x.name === n && ["souvenir", "upgrade"].includes(x.kind));
const legendary = "Legendary souvenir augment",
  rare = "Rare souvenir augment";
function decide(owned, offers, extra = {}) {
  return plan({
    catalog,
    hero: "Hoodwink",
    owned: owned.map(entry),
    offers: offers.map((n) => ({ entry: entry(n), cost: 0 })),
    lives: 1,
    gold: 1200,
    round: "souvenir",
    ...extra,
  });
}
test("Each post-boss reward uses the held souvenirs and preserves gold", () => {
  for (const [other, tier] of [
    [["Side Gunner", "Slyrak's Heart"], rare],
    [["Bandit's Net", "Unicycle"], legendary],
  ]) {
    const r = decide(["Seed Repeater"], [tier, ...other]);
    assert.equal(r.picks[0].entry.name, tier);
    assert.equal(r.remaining, 1200);
    assert.equal(r.ranked.length, 3);
    assert.match(r.picks[0].reasons.join(" "), /unknown/);
  }
});
test("A direct pairing beats a random Legendary in either order and with multiple held souvenirs", () => {
  const a = "Bandit's Net",
    b = "Conifer Caltrops";
  for (const [held, add] of [
    [[a], b],
    [[b], a],
    [["Seed Repeater", a], b],
  ]) {
    const r = decide(held, [add, legendary]);
    assert.equal(r.picks[0].entry.name, add);
    assert.match(r.picks[0].reasons[0], /trees.+mines/);
  }
});
test("A shared skill gets more value after confirmed investment, conflicting movement loses priority", () => {
  const opts = ["Conifer Caltrops", legendary];
  assert.equal(decide(["Seed Repeater"], opts).picks[0].entry.name, legendary);
  assert.equal(
    decide(["Seed Repeater"], opts, {
      augments: ["Acorn Shot · Bonus damage +90"],
    }).picks[0].entry.name,
    opts[0],
  );
  const r = decide(["Gatling Core"], opts);
  assert.match(r.ranked.at(-1).reasons[0], /move/);
});
test("Known survival pressure and socket constraints change the trade-off", () => {
  const owned = ["Seed Repeater"],
    offers = ["Phoenix Ash", legendary];
  assert.equal(
    decide(owned, offers, { lives: 0, context: { role: "tank" } }).picks[0]
      .entry.name,
    "Phoenix Ash",
  );
  const host = catalog.find((e) => e.kind === "item" && e.name === "Butterfly");
  const r = decide(owned, ["Conifer Caltrops", legendary], {
    owned: [entry(owned[0]), host],
    context: { fullSockets: [eid(host)] },
  });
  assert.equal(r.picks[0].entry.name, "Conifer Caltrops");
  assert.match(r.ranked[1].reasons[0], /space/);
  assert.equal(decide([], [legendary]).picks.length, 0);
  assert.equal(
    decide(["Seed Repeater"], ["Seed Repeater", legendary]).picks[0].entry.name,
    legendary,
  );
});

const book = JSON.parse(readFileSync("public/intelligence.json", "utf8"));
const record = /public games/;
const open = (hero, offers, extra = {}) =>
  decide([], offers, { hero, book, ...extra });
test("The first souvenir follows this hero's real results", () => {
  const cards = ["Squirrel Scope", "Seed Repeater", "Side Gunner"];
  for (const order of [cards, [...cards].reverse()]) {
    const r = open("Hoodwink", order);
    assert.deepEqual(
      r.ranked.map((x) => x.entry.name),
      ["Seed Repeater", "Side Gunner", "Squirrel Scope"],
    );
    assert.match(
      r.picks[0].reasons[0],
      /^Won 46% of 6,\d{3} public games\. Hoodwink averages \d+%\.$/,
    );
  }
});
test("A lucky small sample does not lead, and says it is small", () => {
  const cohort = (opener, wins, losses) => ({
    hero: "Hoodwink",
    opener,
    wins,
    losses,
    late: 0,
    rolls: [],
  });
  const small = {
    ...book,
    cohorts: [
      cohort("Seed Repeater", 460, 540),
      cohort("Side Gunner", 4, 1),
      cohort("Squirrel Scope", 230, 770),
    ],
  };
  const r = open("Hoodwink", ["Side Gunner", "Seed Repeater", "Unicycle"], {
    book: small,
  });
  assert.equal(r.picks[0].entry.name, "Seed Repeater");
  const why = (n) => r.ranked.find((x) => x.entry.name === n).reasons.join(" ");
  assert.match(
    why("Side Gunner"),
    /^Few games, so less certain\. Won 80% of 5/,
  );
  assert.match(why("Unicycle"), /No public games/);
});
test("A shared souvenir only beats the hero's own when it is clearly better", () => {
  const first = (hero, offers) => open(hero, offers).picks[0].entry.name;
  // 36% of 196 games is average for Dawnbreaker, and its lead can be luck.
  assert.equal(
    first("Dawnbreaker", [
      "Rigwarl's Backplate",
      "Gleaming Hammer",
      "Admiral's Cutlass",
    ]),
    "Gleaming Hammer",
  );
  const cohort = (opener, wins, losses) => ({
    hero: "Hoodwink",
    opener,
    wins,
    losses,
    late: 0,
    rolls: [],
  });
  const shared = (wins, losses) =>
    open("Hoodwink", ["Squirrel Scope", "Unicycle"], {
      book: {
        ...book,
        cohorts: [
          cohort("Squirrel Scope", 900, 1100),
          cohort("Seed Repeater", 1000, 1000),
          cohort("Unicycle", wins, losses),
        ],
      },
    }).picks[0].entry.name;
  assert.equal(shared(1200, 800), "Unicycle");
  assert.equal(shared(960, 1040), "Squirrel Scope");
});
test("Win rates only rank the opening screen", () => {
  const said = (r) => r.ranked.flatMap((x) => x.reasons).join(" ");
  const two = ["Squirrel Scope", "Side Gunner"];
  assert.match(said(open("Hoodwink", two)), record);
  // A random roll on the screen means a later reward, even if none is recorded.
  assert.doesNotMatch(said(open("Hoodwink", [...two, legendary])), record);
  for (const extra of [
    { owned: [entry("Seed Repeater")] },
    { context: { community: false } },
    { context: { difficulty: 3 } },
    { context: { opener: eid(entry("Seed Repeater")) } },
    { book: undefined },
  ])
    assert.doesNotMatch(said(open("Hoodwink", two, extra)), record);
});
test("Every hero gets one clear opening pick", () => {
  for (const hero of new Set(book.cohorts.map((c) => c.hero))) {
    const offers = book.cohorts
      .filter((c) => c.hero === hero)
      .slice(0, 3)
      .map((c) => c.opener);
    const r = open(hero, offers);
    assert.equal(r.picks.length, 1, hero);
    assert.match(r.picks[0].reasons[0], record, hero);
  }
});
