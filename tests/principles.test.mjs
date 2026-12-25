import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan, lifeKey } from "../src/shop.ts";
import { eid, teamNeed, slots, specials, roleFor } from "../src/context.ts";
import { fresh, record, restoreDraft } from "../src/run.ts";
import { Stability } from "../src/autofill.ts";
const all = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
all.push(...specials(all));
const lib = new Map(all.map((e) => [eid(e), e]));
const item = (n) => {
  const e = all.find(
    (e) =>
      e.name === n && e.kind !== "hero" && (!e.hero || e.hero === "Hoodwink"),
  );
  assert.ok(e, n);
  return e;
};
const offer = (name, cost, effect) => ({ entry: item(name), cost, effect });
const picks = (r) => r.picks.map((p) => p.entry.name);
const life = offer("Extra life", 680),
  eul = offer("Eul's Scepter of Divinity", 3100);
const base = {
  hero: "Hoodwink",
  round: "shop",
  lives: 0,
  livesKnown: true,
  gold: 4908,
  offers: [life, offer("Item Base Stats", 990)],
  owned: [
    "Butterfly",
    "Daedalus",
    "Power Treads",
    "Dragon Lance",
    "Mage Slayer",
    "Desolator",
    "Seed Repeater",
  ].map(item),
};
const budget = (r) =>
  r.remaining + r.picks.reduce((s, p) => s + p.cost * (p.quantity ?? 1), 0);
test("First souvenir changes which ability upgrade to pursue, even if the owned set is identical", () => {
  const seed = item("Seed Repeater"),
    net = item("Bandit's Net");
  for (const [opener, ability] of [
    [seed, "Acorn Shot"],
    [net, "Bushwhack"],
  ]) {
    const r = plan({
      ...base,
      owned: [seed, net],
      gold: 990,
      offers: [
        offer("Acorn Shot", 990, "Bounce count +3"),
        offer("Bushwhack", 990, "Radius +100"),
      ],
      context: { opener: eid(opener), stage: "wave" },
    });
    assert.deepEqual(picks(r), [ability]);
    assert.ok(r.focus.includes(opener.name));
  }
});
test("Owned souvenir upgrade stays eligible, random roll is uncertain, never grant a future effect", () => {
  const name = "Seed Repeater augment",
    r = plan({ ...base, offers: [offer(name, 1584)] });
  assert.deepEqual(picks(r), [name]);
  assert.equal(
    plan({ ...base, owned: [], offers: [offer(name, 1584)] }).picks.length,
    0,
  );
  const free = plan({
    ...base,
    round: "souvenir",
    offers: [offer("Legendary souvenir augment", 0), offer("Unicycle", 0)],
  });
  assert.equal(free.picks[0].entry.key, "random_legendary");
  assert.match(free.picks[0].reasons.join(" "), /unknown/);
  assert.equal(free.remaining, 4908);
});
test("One price, three marginal lives. Stage, role and known count change spending", () => {
  const run = (stage, role, lives = 0) =>
    plan({ ...base, lives, context: { stage, role } });
  const final = run("final", "damage");
  assert.equal(final.picks[0].quantity, 3);
  assert.equal(final.remaining, 1878);
  assert.equal(run("wave", "damage").picks[0].quantity, 1);
  assert(!picks(run("wave", "damage", 1)).includes("Extra life"));
  assert.match(run("wave", "tank").alerts.join(" "), /frontline/);
  assert.ok(
    run("boss", "tank", 1).picks.find((x) => x.entry.key === lifeKey).quantity >
      run("boss", "damage", 1).picks.find((x) => x.entry.key === lifeKey)
        .quantity,
  );
  assert(
    !picks(
      plan({
        ...base,
        context: { stage: "final", role: "tank" },
        livesKnown: false,
      }),
    ).includes("Extra life"),
  );
  for (const stage of ["wave", "boss", "unknown", "approach", "final"])
    for (const role of ["damage", "tank", "boss", "wave"])
      for (const lives of [0, 1, 2, 3]) {
        const r = run(stage, role, lives);
        assert.equal(budget(r), base.gold);
        assert(r.remaining >= 0);
        assert(
          (r.picks.find((p) => p.entry.key === lifeKey)?.quantity ?? 0) +
            lives <=
            3,
        );
      }
  const butterfly = plan({
    ...base,
    gold: 1995,
    owned: [item("Eaglesong"), item("Seed Repeater")],
    offers: [life, offer("Butterfly", 1914)],
    context: { stage: "wave" },
    lives: 2,
  });
  assert.deepEqual(picks(butterfly), ["Butterfly"]);
  assert.equal(butterfly.remaining, 81);
});
test("Full slots flag Eul’s. A safe upgrade can free room before the purchase", () => {
  const input = {
    ...base,
    lives: 1,
    offers: [eul, offer("Black King Bar", 100)],
    context: { need: "damage", stage: "approach" },
  };
  const full = plan(input);
  assert.deepEqual(picks(full), []);
  assert.match(full.alerts.join(" "), /Eul’s.*six slots.*damage/);
  assert.deepEqual(picks(plan({ ...input, owned: base.owned.slice(1) })), [
    eul.entry.name,
  ]);
  const gear = [
    "Eaglesong",
    "Quarterstaff",
    "Dragon Lance",
    "Daedalus",
    "Power Treads",
    "Mage Slayer",
  ].map(item);
  const both = plan({
    ...input,
    owned: gear,
    gold: 6000,
    offers: [eul, offer("Butterfly", 1900)],
  });
  assert.deepEqual(picks(both), ["Butterfly", eul.entry.name]);
  assert.equal(both.remaining, 1000);
  const dup = plan({
    ...input,
    owned: [gear[0], gear[0], ...gear.slice(2, 5)],
    gold: 10000,
    offers: [eul, offer("Butterfly", 3000), offer("Desolator", 3000)],
  });
  assert(dup.picks.length <= 2);
});
test("A backpack item does not confer active defenses, and team overrides outrank estimates", () => {
  const cloak = item("Cloak");
  const owned = [cloak],
    positions = { 6: eid(cloak) };
  assert.equal(slots(owned, positions).backpack.length, 1);
  const call = plan({
    ...base,
    owned,
    positions,
    offers: [offer("Glimmer Cape", 1300)],
    context: { stage: "boss" },
  });
  assert.match(call.alerts.join(" "), /No dedicated/);
  assert.ok(picks(call).includes("Glimmer Cape"));
  const team = ["Sniper", "Lina", "Ursa"];
  assert.equal(teamNeed({ team }), "tank");
  assert.equal(teamNeed({ team, need: "damage" }), "damage");
  assert.equal(teamNeed({ team: team.slice(1) }), "unknown");
  assert.equal(roleFor("Axe"), "tank");
  const shop = {
    ...base,
    owned: [],
    offers: [offer("Pipe of Insight", 1000), offer("Daedalus", 1000)],
    gold: 1000,
  };
  const tank = plan({ ...shop, context: { team } }),
    damage = plan({ ...shop, context: { team, need: "damage" } });
  assert.deepEqual(picks(tank), ["Pipe of Insight"]);
  assert.deepEqual(picks(damage), ["Daedalus"]);
});
test("Logs repeat lives, cleans stale inputs and restores context without auto stage", () => {
  const id = eid(life.entry);
  let d = {
    ...fresh("Hoodwink"),
    context: { stage: "boss", team: ["Axe"], role: "damage" },
    livesKnown: true,
    prices: { [id]: "680" },
    items: [id],
    gold: "2040",
  };
  for (let i = 1; i <= 3; i++) {
    d = record(d, id, lib);
    assert.equal(d.lives, i);
    assert.equal(+d.gold, 2040 - 680 * i);
  }
  assert.deepEqual(d.items, []);
  assert.equal(record(d, id, lib), d);
  const restored = restoreDraft(
    JSON.stringify({
      ...d,
      stageHint: { stage: "final" },
      augments: ["Acorn Shot +3 bounces", {}],
    }),
    d.hero,
    lib,
  );
  assert.deepEqual(restored.context, d.context);
  assert.equal(restored.stageHint, undefined);
  assert.deepEqual(restored.augments, ["Acorn Shot +3 bounces"]);
  const bonus = eid(item("Seed Repeater augment"));
  const upgraded = record(
    {
      ...d,
      gold: "1584",
      items: [bonus],
      prices: { [bonus]: "1584" },
      effects: { [bonus]: "Acorn Shot chance" },
    },
    bonus,
    lib,
  );
  assert.deepEqual(upgraded.gear, []);
  assert.match(upgraded.augments[0], /Acorn Shot/);
});
test("A changing board requires a fresh confirmed pair even if it reverts", () => {
  const s = new Stability();
  const board = (n) => ({
    round: "shop",
    warnings: [],
    reliable: true,
    offers: [{ id: "A", confidence: 1, price: n }],
  });
  assert.deepEqual(
    [1, 1, 2, 1, 1].map((n) => s.step(board(n))),
    ["confirming", "apply", "confirming", "confirming", "apply"],
  );
});
