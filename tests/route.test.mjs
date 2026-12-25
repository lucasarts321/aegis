import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eid, specials } from "../src/context.ts";
import { examples } from "../src/community.ts";
import { plan } from "../src/shop.ts";
import { readRoll } from "../src/route.ts";

const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
catalog.push(...specials(catalog));
function get(name) {
  const e = catalog.find((x) => x.name === name);
  assert.ok(e, name);
  return e;
}
const seed = get("Seed Repeater");
const card = (name, cost, effect, extra = {}) => ({
  entry: get(name),
  cost,
  effect,
  ...extra,
});
const acorn = card("Acorn Shot", 1584, "Bounce count +3");
const ring = card(
  "Ring of Health",
  1200,
  "Acorn Shot · Bonus damage +90 / Base damage +10%",
  { parent: "Perseverance" },
);
const stone = card("Void Stone", 1200, "Acorn Shot · Bounce count +2", {
  parent: "Perseverance",
});
const energy = card(
  "Energy Booster",
  1050,
  "Acorn Shot · Bounce count +1 / Mana -30",
  { parent: "Soul Booster" },
);
const at = (offers = [], patch = {}) =>
  plan({
    hero: "Hoodwink",
    catalog: catalog.values(),
    offers,
    owned: [seed],
    gold: 971,
    lives: 2,
    round: "shop",
    context: { stage: "wave" },
    builds: examples,
    ...patch,
  });

test("All heroes can form a local path, pin an opening souvenir roll and stop saving at the last shop", () => {
  const heroes = catalog.filter(
    (e) => e.collection === "midway" && e.kind === "hero",
  );
  assert.equal(heroes.length, 31);
  for (const { name: hero } of heroes) {
    const start = catalog.find(
      (x) =>
        x.kind === "souvenir" && (x.hero === hero || x.pool?.includes(hero)),
    );
    const offer = card(start.name + " augment", 1380, "Trigger chance +9%");
    const patch = { hero, owned: [start], builds: [] };
    const a = at([offer], patch);
    assert.equal(a.route.opener, start.name, hero);
    assert.ok(a.route.goals.length, hero);
    assert.ok(a.route.goals.every((g) => !g.hits));
    assert.equal(a.route.pin.shortfall, 409, hero);
    const b = at([offer], { ...patch, context: { stage: "final" } });
    assert.equal(b.route.pin, undefined);
    assert.equal(b.route.reserve, undefined);
  }
});
test("Unknown opener, first choice, an unrelated difficulty and a single match cannot create a consensus", () => {
  assert.equal(
    at([acorn], { owned: [seed, get("Bandit's Net")] }).route,
    undefined,
  );
  assert.equal(
    at([card("Seed Repeater", 0)], { round: "souvenir", owned: [] }).route,
    undefined,
  );
  for (const patch of [
    { context: { difficulty: 4 } },
    { context: { community: false } },
    { builds: examples.slice(0, 1) },
  ])
    assert(at([], patch).route.goals.every((x) => !x.hits));
});
test("Repeated target shows owned and missing components, backpack and socket status", () => {
  const held = get("Crystalys");
  const route = at([], { owned: [seed, held] }).route;
  const d = route.goals.find((g) => g.name === "Daedalus");
  assert.deepEqual(d.have, ["Crystalys"]);
  assert.deepEqual(d.need, ["Demon Edge"]);
  assert.equal(d.state, "building");
  assert.match(d.socket, /Item Base Stats/);
  const packed = get("Daedalus");
  const id = eid(packed);
  const now = at([], {
    owned: [seed, packed],
    positions: { 6: id },
    context: { fullSockets: [id] },
  }).route;
  const goal = now.goals.find((g) => g.name === "Daedalus");
  assert.equal(goal.state, "backpack");
  assert.match(goal.socket, /full/);
  assert.deepEqual(goal.need, []);
});
test("Shared components lead to a single branch and change the actual optimizer", () => {
  const builds = examples.map((b) => ({
    ...b,
    items: ["Ballista", "Hydra's Breath"],
    statsOn: [],
  }));
  const result = at([card("Dragon Lance", 900)], { builds });
  // Public results can add goals of their own, but these two share one.
  const shared = result.route.goals.filter((g) => g.hits);
  assert.equal(shared.length, 1);
  assert.ok(builds[0].items.includes(shared[0].alternative));
  assert.equal(result.picks[0].entry.name, "Dragon Lance");
  assert.match(result.picks[0].reasons[0], /one finish/);
});
test("Unpriced, negative, incompatible, limited and invisible offers never become pin requests", () => {
  for (const offer of [
    card("Black King Bar", 1500, ring.effect),
    { ...energy, pinnable: false },
    { ...energy, effect: "Acorn Shot · Damage -100" },
    { ...energy, effect: "Acorn Shot · Mana cost / Cooldown" },
    card("Extra life", 2000),
    card("Mjollnir", 2200),
    card("Seed Repeater augment", 1080, "Chance -9%"),
  ])
    assert.equal(at([offer]).route.pin, undefined, offer.entry.name);
  for (const r of [
    at([acorn, card("Cloak", null)]),
    at([acorn], { goldKnown: false }),
    at([acorn], { round: "souvenir" }),
    at([acorn], { gold: 1584 }),
  ])
    assert.equal(r.route.pin, undefined);
  const negative = at([
    card("Blades of Attack", 450, "Health -30"),
    card("Crystalys", 2000),
  ]);
  assert.equal(negative.picks.length, 0);
});
test("Only visible signed values count and lower cooldown differs from lower damage", () => {
  assert.ok(readRoll("Cooldown -10%").upside);
  assert.ok(readRoll("Mana cost -10%").upside);
  assert.ok(readRoll("Damage −90").downside);
  assert.ok(readRoll("Acorn Shot · +90 damage").upside);
  assert.ok(readRoll("Bonus damage +60 / Base damage").uncertain);
  assert.equal(readRoll("Cooldown / Mana cost").upside, 0);
});
test("Pick one high-impact pin, name its parent and distinguish now from later", () => {
  const a = at([energy, acorn]);
  assert.equal(a.route.pin.name, "Acorn Shot");
  assert.equal(a.route.pin.shortfall, 613);
  const b = at([energy]);
  assert.equal(b.route.pin.parentId, "dota/item/soul_booster");
  assert.equal(b.route.pin.shortfall, 79);
  assert.match(b.route.pin.caution, /penalty/);
  const c = at(
    [
      ring,
      stone,
      card("Perseverance", 2400),
      card("Seed Repeater augment", 1584, "Acorn shot chance"),
    ],
    { gold: 2742 },
  );
  assert.deepEqual(
    c.picks.map((o) => o.entry.name),
    ["Seed Repeater augment"],
  );
  assert.equal(c.route.pin.parent, "Perseverance");
  assert.equal(c.route.pin.shortfall, 0);
  assert.equal(c.route.pin.afterBuys, 42);
  assert.equal(c.route.reserve.gold, 1158);
});
test("Only matching observed parent cards bundle effects and no bought part is pinned", () => {
  const product = card("Perseverance", 2400);
  const result = at([ring, stone, product], { gold: 2400 });
  assert.equal(result.picks.length, 1);
  assert.equal(result.picks[0].entry.name, "Perseverance");
  assert.ok(result.picks[0].reasons.some((t) => t.includes("carry over")));
  assert.equal(result.route.pin, undefined);
  assert.ok(
    at([ring, { ...stone, parent: "Unknown" }, product], {
      gold: 2400,
    }).ranked.every((r) => !r.reasons.some((t) => t.includes("carry over"))),
  );
});
test("A remembered quote cannot spend, duplicate or overwrite live terms", () => {
  const pin = at([acorn]).route.pin;
  const missing = at([], { pin, gold: 2000 });
  assert.equal(missing.picks.length, 0);
  assert.equal(missing.route.tracked.shortfall, 0);
  const changed = at([{ ...acorn, cost: 1900, effect: "Bounce count +2" }], {
    pin,
    gold: 1650,
  });
  assert.equal(changed.picks.length, 0);
  assert.equal(changed.route.pin.shortfall, 250);
  assert.ok(changed.route.notes.some((n) => n.includes("changed")));
  const ready = at([acorn], { pin, gold: 1600 });
  assert.equal(ready.picks[0].entry.name, "Acorn Shot");
  assert.equal(ready.route.pin, undefined);
});
test("Revive protection and available sockets govern augment advice", () => {
  const r = at([card("Extra life", 730), acorn], {
    context: { role: "tank" },
    gold: 1600,
    lives: 0,
  });
  assert.equal(r.picks[0].entry.name, "Extra life");
  assert.equal(r.route.pin.afterBuys, 714);
  const gear = get("Butterfly");
  const full = at([acorn], {
    context: { fullSockets: [eid(gear)] },
    owned: [gear, seed],
  });
  assert.equal(full.route.pin, undefined);
  assert.equal(full.ranked[0].score, 0);
});
