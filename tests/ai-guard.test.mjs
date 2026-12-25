import test from "node:test";
import assert from "node:assert/strict";
import { reuse, shopKey } from "../src/ai/key.ts";
import { AiPlanner } from "../src/ai/planner.ts";
import { present } from "../src/ai/present.ts";
import { Visits } from "../src/ai/visits.ts";

const offers = [
  { id: "o1", name: "Cloak", type: "item", price: 900, can_pin: true },
  { id: "o2", name: "Extra life", type: "extra life", price: 680 },
  {
    id: "o3",
    name: "Acorn Shot",
    type: "augment for a hero ability",
    price: 1500,
    rolled_effect: "Bounce count +3",
    can_pin: true,
  },
];
const facts = (more = {}) => ({
  hero: "Hoodwink",
  first_souvenir: { name: "Seed Repeater" },
  other_souvenirs: [],
  team: "not known",
  team_need: "not known",
  next_fight: "a boss",
  gold: 1000,
  extra_lives: 1,
  extra_lives_maximum: 3,
  attack_speed: 200,
  equipped: [{ name: "Boots of Speed", sockets: 1, open_sockets: 1 }],
  backpack: [],
  reroll: { price: 209 },
  offers,
  ...more,
});
const plan = {
  headline: "Buy Cloak",
  steps: [
    {
      action: "buy",
      offer_id: "o1",
      quantity: 1,
      total_price: 900,
      goes_on: null,
      keep_in_backpack: false,
      replaces: null,
      why: "Magic resistance",
    },
  ],
  gold_left: 100,
  saving: null,
  overlooked: [],
  hunt: [],
  build_note: "",
};
const row = (f = facts()) => {
  const { soft, ids } = shopKey(f);
  return { soft, ids, plan };
};
const same = (f) =>
  shopKey(f).core === shopKey(facts()).core && !!reuse(row(), shopKey(f), f);

test("screen flicker is the same shop", () => {
  assert.ok(same(facts()));
  assert.ok(same(facts({ attack_speed: 338, magic_resistance: "50%" })));
  assert.ok(same(facts({ next_fight: "not known" })));
  assert.ok(same(facts({ extra_lives: "not known" })));
  assert.ok(same(facts({ reroll: "price not read" })));
  assert.ok(
    same(
      facts({ equipped: [{ name: "Boots of Speed", sockets: "not read" }] }),
    ),
  );
  assert.ok(same(facts({ run_so_far: [{ shop: 1 }] })));
});
test("cards read in another order keep the plan on the right card", () => {
  const f = facts({
    offers: [offers[2], offers[0], offers[1]].map((o, i) => ({
      ...o,
      id: "o" + (i + 1),
    })),
  });
  assert.equal(shopKey(f).core, shopKey(facts()).core);
  assert.equal(reuse(row(), shopKey(f), f).steps[0].offer_id, "o2");
});
test("a purchase, reroll, new price, life or fight is a change", () => {
  assert.ok(!same(facts({ offers: offers.slice(1) })));
  assert.ok(
    !same(
      facts({ offers: [{ ...offers[0], price: 850 }, ...offers.slice(1)] }),
    ),
  );
  assert.ok(!same(facts({ backpack: ["Cloak"] })));
  assert.ok(!same(facts({ extra_lives: 2 })));
  assert.ok(!same(facts({ reroll: { price: 230 } })));
  assert.ok(!same(facts({ next_fight: "the final boss" })));
  assert.ok(
    !same(
      facts({
        equipped: [{ name: "Boots of Speed", sockets: 1, open_sockets: 0 }],
      }),
    ),
  );
});
test("gold counts only when it alters what the plan can do", () => {
  const f = facts({ gold: 1050 });
  assert.equal(reuse(row(), shopKey(f), f).gold_left, 150);
  // Enough for a reroll or a life on top of the plan, or too little for it.
  assert.ok(!same(facts({ gold: 1110 })));
  assert.ok(!same(facts({ gold: 1600 })));
  assert.ok(!same(facts({ gold: 899 })));
});

function bench(options = {}) {
  const log = { asked: [], loaded: 0 };
  const planner = new AiPlanner({
    enabled: async () => options.on ?? true,
    saved: async () => (log.loaded++, options.rows ?? []),
    ask: async (job) => {
      log.asked.push(job);
      return options.ask ? options.ask(job) : { plan };
    },
  });
  // One look and one check every half second, like the app.
  const run = async (f, from, to) => {
    for (let t = from; t <= to; t += 500) {
      planner.look(f, "7", t);
      await planner.tick(t);
    }
  };
  return { planner, log, run };
}
test("switched off, nothing is loaded or asked", async () => {
  const { log, run } = bench({ on: false });
  await run(facts(), 0, 20000);
  assert.deepEqual([log.asked.length, log.loaded], [0, 0]);
});
test("a steady shop is asked about once", async () => {
  const { planner, log, run } = bench();
  await run(facts(), 0, 1000);
  assert.equal(log.asked.length, 0);
  await run(facts(), 1500, 60000);
  await run(undefined, 60500, 62000);
  await run(facts({ attack_speed: 90 }), 62500, 70000);
  assert.equal(log.asked.length, 1);
  assert.equal(log.asked[0].request.store, false);
  assert.equal(planner.plan(facts()).headline, "Buy Cloak");
  await run(facts({ offers: offers.slice(1) }), 70500, 80000);
  assert.equal(log.asked.length, 2);
});
test("missing details get more time before the call", async () => {
  const { log, run } = bench();
  const f = facts({ next_fight: "not known" });
  await run(f, 0, 3500);
  assert.equal(log.asked.length, 0);
  await run(f, 4000, 4000);
  assert.equal(log.asked.length, 1);
});
test("a plan saved before a restart is used without a call", async () => {
  const { planner, log, run } = bench({ rows: [row()] });
  await run(facts({ gold: 1020 }), 0, 20000);
  assert.equal(log.asked.length, 0);
  assert.equal(planner.plan(facts({ gold: 1020 })).gold_left, 120);
});
test("one call at a time, and a late reply is not shown on another shop", async () => {
  let reply;
  const { planner, log } = bench({
    ask: () => new Promise((r) => (reply = r)),
  });
  const later = facts({ offers: offers.slice(1) });
  planner.look(facts(), "7", 0);
  const first = planner.tick(2000);
  await new Promise(setImmediate);
  planner.look(later, "7", 2500);
  await planner.tick(9000);
  assert.equal(log.asked.length, 1);
  reply({ plan });
  await first;
  assert.equal(planner.plan(later), undefined);
  assert.ok(planner.plan(facts()));
});
test("a refusal or an error rests for a minute", async () => {
  for (const ask of [
    () => ({ reason: "day limit" }),
    () => {
      throw Error("offline");
    },
  ]) {
    const { planner, log, run } = bench({ ask });
    await run(facts(), 0, 60000);
    assert.equal(log.asked.length, 1);
    assert.equal(planner.plan(facts()), undefined);
    await run(facts(), 62000, 63000);
    assert.equal(log.asked.length, 2);
  }
});
test("an impossible plan is never shown and never asked for again", async () => {
  const broken = {
    ...plan,
    steps: [{ ...plan.steps[0], offer_id: "o3", total_price: 1500 }],
  };
  const { planner, log, run } = bench({ ask: () => ({ plan: broken }) });
  await run(facts(), 0, 200000);
  assert.equal(log.asked.length, 1);
  assert.equal(planner.plan(facts()), undefined);
});
test("facts that look private are not sent", async () => {
  const { log, run } = bench();
  await run(facts({ team: ["123456789"] }), 0, 20000);
  assert.equal(log.asked.length, 0);
});

test("prices and gold on the phone come from the shop", () => {
  const local = { build: ["200 attack speed"] };
  const wrong = {
    ...plan,
    gold_left: 999,
    steps: [{ ...plan.steps[0], total_price: 1 }],
  };
  const entries = offers.map((o) => ({ name: o.name }));
  const p = present(wrong, facts(), local, entries);
  assert.deepEqual(
    [p.steps[0].cost, p.spend, p.remaining, p.steps[0].entry.name],
    [900, 900, 100, "Cloak"],
  );
  assert.equal(present(wrong, facts({ gold: 10 }), local, entries), undefined);
});
test("earlier shops are remembered for one run", () => {
  const v = new Visits();
  const seen = (board, owned, gold) => ({ board, owned, gold, lives: 1 });
  assert.deepEqual(v.step("1", 0, seen(["a", "b", "c"], ["Boots"], 900)), []);
  // One card bought is still the same visit.
  assert.deepEqual(v.step("1", 9000, seen(["a", "b"], ["Boots"], 100)), []);
  const [first] = v.step("1", 200000, seen(["x"], ["Boots", "Cloak"], 1500));
  assert.deepEqual(first, {
    stage: "unknown",
    gold: 900,
    gained: ["Cloak"],
    livesAfter: 1,
  });
  assert.deepEqual(v.step("2", 201000, seen(["x"], [], 0)), []);
});
