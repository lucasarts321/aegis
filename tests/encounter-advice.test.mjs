import test from "node:test";
import assert from "node:assert/strict";
import { rescueAdvice } from "../src/rescue-advice.ts";
import { adviseEvent, events } from "../src/reward-tools.ts";
import { eid } from "../src/context.ts";

const item = (key, name) => ({ collection: "midway", kind: "item", key, name });
const blade = item("mage_slayer", "Mage Slayer");
const shawl = item("shawl", "Shawl");
const opener = { name: "Seed Repeater", description: "Fire an Acorn Shot" };
const row = (host, slot, empty = 1, effects = []) => ({
  slot,
  name: host.name,
  host: eid(host),
  empty,
  occupied: effects.length,
  colors: [...effects.map(() => "blue"), ...Array(empty).fill("empty")],
  redRims: [],
  curse: "none",
  bindings: effects.map((effect, index) => ({ index, effect, curse: "none" })),
});
const base = {
  hero: "Hoodwink",
  attribute: "Agility",
  context: { stage: "wave" },
  opener,
  gear: [blade],
  gold: 3200,
  lives: 2,
  inventory: [
    row(blade, 0, 1, [
      "Acorn Shot · +90 damage",
      "Seed Repeater · +12% chance",
    ]),
  ],
};
const socket = {
  host: eid(blade),
  total: 2,
  useful: 2,
  core: "Acorn Shot",
  open: true,
  charge: false,
  upgradable: true,
  curse: "none",
};
const card = (key, name = key, fields = {}) => ({
  key,
  name,
  effect: name,
  ...fields,
});
const leave = card("leave", "Leave");
const gold = card("gold", "Take the Gold", { gold: 750, effect: "+750 gold" });
const board = (npc, ...choices) => ({ npc, reliable: true, choices });
const check = (screen, input = {}) =>
  rescueAdvice(screen, { ...base, ...input });
const zappy = board(
  "Zappy",
  card("magic_resistance", "Magic Resistance"),
  card("spell_amp", "Spell Amplification"),
  gold,
);
const bashy = board("Bashy", card("glass_cannon", "Glass Cannon"), gold);
const keeno = board(
  "Keeno",
  card("aoe_bonus", "Area of Effect"),
  card("cooldown_reduction", "Cooldown Reduction"),
  gold,
);
const splashy = board(
  "Splashy",
  card("plunge", "Plunge Augment", {
    gain: "Intelligence",
    loss: "Strength",
    effect: "+30 Intelligence / -20 Strength",
  }),
  card("splash", "Splash Augment", {
    gain: "Intelligence",
    loss: "Agility",
    effect: "+10 Intelligence / -5 Agility",
  }),
  gold,
);
const fortuna = board(
  "Fortuna",
  card("safe", "Safe Option", { gold: 300, effect: "+300 gold" }),
  card("random_gold", "Reach for the Chest", { effect: "100–1,000 gold" }),
);
const egg = board(
  "Eggmund",
  card("take_egg", "Take the Egg", { gold: 500 }),
  leave,
);
const life = board(
  "Asmodeal",
  card("trade_gold", "Gold", { gold: 800 }),
  leave,
);
const rubick = board(
  "Rubick",
  card("tome", "Purchase the Tome", { price: 500 }),
  card("scroll", "Purchase the Scroll", { price: 250 }),
  leave,
);
const doozy = board(
  "Doozy",
  card("item_extra_charge", "+1 Item Charge", { price: 2000 }),
  card("universal_amplifier", "Augment Amplifier", { price: 1000 }),
  leave,
);
const ditto = board(
  "Ditto",
  card("duplicate", "Duplicate Augment", { price: 1600 }),
  leave,
);
const shifty = board(
  "Shifty",
  card("fill", "Fill Augment Slots", { price: 1200 }),
  leave,
);
const smitty = board(
  "Smitty",
  card("reroll", "Tune Augments", { price: 900 }),
  leave,
);
const scrap = board("Recycleseus", card("scrap", "Scrap Item"), leave);

test("All 13 additional NPCs give an offer-specific response and never commit an incomplete read", () => {
  const panels = [
    zappy,
    bashy,
    keeno,
    splashy,
    fortuna,
    egg,
    life,
    rubick,
    doozy,
    ditto,
    shifty,
    smitty,
    scrap,
  ];
  assert.equal(new Set(panels.map((b) => b.npc)).size, 13);
  for (const screen of panels) {
    const before = structuredClone(screen),
      input = structuredClone(base);
    const result = check(screen);
    assert.ok(result.title && result.detail);
    assert.ok(
      !result.pick || screen.choices.some((c) => c.name === result.pick),
    );
    assert.doesNotMatch(JSON.stringify(result), /undefined|NaN|Infinity/);
    assert.deepEqual(
      check({ ...screen, choices: screen.choices.toReversed() }),
      result,
    );
    assert.equal(check({ ...screen, reliable: false }).pick, undefined);
    assert.equal(
      check({ ...screen, choices: [...screen.choices, screen.choices[0]] })
        .pick,
      undefined,
    );
    assert.deepEqual(screen, before);
    assert.deepEqual(base, input);
  }
});

test("Zappy and Keeno account for team need, existing protection and boss timing", () => {
  assert.equal(check(zappy).pick, "Magic Resistance");
  const mage = { hero: "Lina", context: { need: "damage" } };
  assert.equal(check(zappy, mage).pick, "Spell Amplification");
  assert.equal(check(zappy, { ...mage, lives: 0 }).pick, "Magic Resistance");
  assert.equal(
    check(zappy, { ...mage, gear: [], inventory: [] }).title,
    "Check Magic Resistance",
  );
  assert.equal(check(keeno).pick, "Area of Effect");
  assert.equal(
    check(keeno, { context: { stage: "final" } }).pick,
    "Cooldown Reduction",
  );
  for (const screen of [keeno, zappy])
    assert.equal(
      check(screen, { context: { fullSockets: [eid(blade)] } }).pick,
      gold.name,
    );
});

test("Bashy needs a damage gap, a pocket of spare lives and a free socket", () => {
  assert.equal(check(bashy, { hero: "Sniper" }).pick, "Glass Cannon");
  for (const patch of [
    { hero: "Axe" },
    { lives: 0 },
    { lives: undefined },
    { inventory: [] },
    { context: { need: "tank" } },
  ])
    assert.equal(check(bashy, { hero: "Sniper", ...patch }).pick, gold.name);
});

test("Splashy uses the actual rolled attributes, gold amount and equipped space", () => {
  const cash = check(splashy, { gold: 4392 });
  assert.equal(cash.pick, "Take the Gold");
  assert.match(cash.detail, /750 gold.*5,142/);
  assert.equal(
    check(splashy, { hero: "Crystal Maiden", attribute: "Intelligence" }).pick,
    "Splash Augment",
  );
  const rolled = structuredClone(splashy);
  Object.assign(rolled.choices[0], {
    gain: "Agility",
    loss: "Intelligence",
    effect: "+30 Agility / -20 Intelligence",
  });
  assert.equal(check(rolled).pick, "Plunge Augment");
  assert.equal(
    check(rolled, { inventory: [row(blade, 0, 0)] }).pick,
    "Take the Gold",
  );
  delete rolled.choices[1].loss;
  assert.equal(check(rolled).pick, undefined);
});

test("Fortuna never assumes a uniform distribution or an act bounty", () => {
  assert.equal(check(fortuna).pick, "Reach for the Chest");
  for (const patch of [
    { hero: "Axe" },
    { gold: 10 },
    { lives: 0 },
    { context: { stage: "final" } },
  ])
    assert.equal(check(fortuna, patch).pick, "Safe Option");
  assert.doesNotMatch(check(fortuna).detail, /550/);
});

test("Eggmund accounts for the healing risk, an already carried egg, and return offers", () => {
  assert.equal(check(egg).pick, "Take the Egg");
  assert.match(check(egg).detail, /500.*25%/);
  assert.equal(check(egg, { hero: "Dawnbreaker" }).pick, "Leave");
  assert.equal(check(egg, { lives: 0 }).pick, "Leave");
  assert.equal(
    check(egg, { carried: ["midway/item/dark_carnival_fragile_egg"] }).pick,
    undefined,
  );
  const turn = card("turn_in_egg", "Turn in the Egg", { gold: 500 });
  const bank = check(
    board(
      "Eggmund",
      turn,
      card("double_or_nothing", "Double or Nothing", { gold: 1000 }),
    ),
  );
  assert.equal(bank.pick, turn.name);
  assert.match(bank.detail, /500.*1,000/);
  assert.equal(
    check(board("Eggmund", card("no_egg", "No Egg"))).title,
    "Leave",
  );
});

test("Asmodeal never values a permanent lost slot like a one-time revive", () => {
  assert.equal(check(life).pick, "Leave");
  assert.match(check(life).detail, /permanent.*800/);
  const condition = board(
    "Asmodeal",
    card("trade_unwavering_condition", "Unwavering Condition"),
    leave,
  );
  assert.match(check(condition).detail, /caps max HP/);
  const discount = board(
    "Asmodeal",
    card("trade_shop_discount", "Hexed Bargain"),
    leave,
  );
  assert.equal(check(discount, { hero: "Ursa" }).pick, "Hexed Bargain");
  assert.equal(check(discount, { hero: "Ursa", lives: 0 }).pick, "Leave");
  assert.equal(
    check(discount, { hero: "Ursa", context: { stage: "final" } }).pick,
    "Leave",
  );
});

test("Rubick values the original prices and protects a carried Tome", () => {
  assert.equal(check(rubick).pick, "Purchase the Tome");
  assert.equal(check(rubick, { gold: 260 }).pick, "Purchase the Scroll");
  assert.equal(check(rubick, { gold: 220 }).pick, "Leave");
  const keep = check(rubick, {
    carried: ["midway/item/dark_carnival_tome_of_aghanim"],
  });
  assert.equal(keep.pick, "Purchase the Scroll");
  assert.match(keep.detail, /unused/);
  assert.match(
    check(board("Rubick", card("give_item", "Offer an Item"))).detail,
    /payout/,
  );
});

test("Doozy compares only verified open targets and the actual two quotes", () => {
  const amp = {
    action: "amplify",
    state: "ready",
    host: eid(blade),
    slot: 0,
    name: "Mage Slayer",
    useful: 2,
  };
  const options = { targets: [amp] };
  const call = check(doozy, options);
  assert.equal(call.pick, "Augment Amplifier");
  assert.match(
    call.detail,
    /1,000 gold leaves 2,200.*2 verified rolls.*Mage Slayer/,
  );
  const charge = { ...socket, useful: 0, core: "", charge: true };
  assert.equal(check(doozy, { socket: charge }).pick, "+1 Item Charge");
  assert.equal(check(doozy, { ...options, gold: 999 }).pick, "Leave");
  assert.equal(check(doozy, { ...options, gear: [] }).pick, "Leave");
  assert.equal(
    check(doozy, { ...options, inventory: [row(blade, 0, 0)] }).pick,
    "Leave",
  );
  assert.equal(
    check(doozy, {
      targets: [{ ...amp, state: "check", reason: "Inspect curse." }],
    }).pick,
    undefined,
  );
  assert.equal(
    check(doozy, { socket: { ...socket, curse: "attached" } }).pick,
    "Leave",
  );
});

test("Ditto needs every candidate to be useful, clean, affordable and socketable", () => {
  assert.equal(check(ditto, { socket }).pick, "Duplicate Augment");
  assert.equal(
    check(ditto, { inventory: [row(blade, 0, 1, ["Acorn Shot · +90 damage"])] })
      .pick,
    "Duplicate Augment",
  );
  for (const patch of [
    { useful: 1 },
    { curse: "unknown" },
    { host: "stale" },
    { open: false },
  ])
    assert.equal(
      check(ditto, { socket: { ...socket, ...patch } }).pick,
      "Leave",
    );
});

test("Shifty protects core equipment for the next two fights and detects a return", () => {
  const spare = { gear: [shawl], inventory: [row(shawl, 0, 2)] };
  assert.equal(check(shifty, spare).pick, "Fill Augment Slots");
  assert.equal(
    check(shifty, { ...spare, context: { stage: "boss" } }).pick,
    "Leave",
  );
  assert.equal(check(shifty, { ...spare, hero: "Axe" }).pick, "Leave");
  assert.equal(
    check(board("Shifty", card("collect", "Collect Item"))).pick,
    "Collect Item",
  );
});

test("Smitty protects opener-linked augments even with manual changes", () => {
  const replace = { socket: { ...socket, useful: 0, core: "" } };
  assert.equal(check(smitty, replace).pick, "Leave");
  assert.equal(
    check(smitty, { ...replace, inventory: [] }).pick,
    "Tune Augments",
  );
  assert.equal(
    check(smitty, { ...replace, inventory: [], lives: 0 }).pick,
    "Leave",
  );
});

test("Recycleseus treats a hovered spare as a check, never a confirmed sale", () => {
  const select = {
    ...board("Recycleseus", scrap.choices[0]),
    selecting: true,
    hovered: "SHAWL",
    hoveredEffect: "Acorn Shot · Bonus Damage +90",
  };
  const inspect = check(select, { backpack: [shawl] });
  assert.match(inspect.detail, /destroys Shawl.*Acorn Shot/);
  assert.equal(inspect.pick, undefined);
  assert.equal(
    check(select, { backpack: [shawl], inventory: [] }).title,
    "Cancel selection",
  );
  assert.equal(check(scrap).pick, "Leave");
});

test("Covered prices, missing balances and zero lives never turn into free purchases", () => {
  for (const panel of [shifty, ditto, smitty, doozy, rubick]) {
    const hidden = structuredClone(panel);
    delete hidden.choices[0].price;
    assert.equal(check(hidden, { socket }).pick, undefined);
    assert.equal(check(panel, { socket, gold: undefined }).pick, undefined);
    assert.equal(check(panel, { socket, lives: 0 }).pick, "Leave");
  }
  for (const npc of ["Shifty", "Ditto", "Smitty"]) {
    const select = structuredClone(
      [shifty, ditto, smitty].find((t) => t.npc === npc),
    );
    select.selecting = true;
    select.choices = select.choices.slice(0, 1);
    delete select.choices[0].price;
    assert.equal(check(select).title, "Check the price");
  }
});

test("Manual fallback covers the entire non-shop, non-Crumpy roster", () => {
  for (const npc of [
    "Eggmund",
    "Doozy",
    "Asmodeal",
    "Shifty",
    "Ditto",
    "Smitty",
    "Recycleseus",
    "Rubick",
    "Bashy",
    "Zappy",
    "Keeno",
    "Pogo",
    "Tubby",
    "Splashy",
    "Fortuna",
  ]) {
    assert.ok(events.find((e) => e.name === npc));
    assert.ok(
      adviseEvent(npc.toLowerCase(), { prices: {}, danger: false }).call,
    );
  }
});
