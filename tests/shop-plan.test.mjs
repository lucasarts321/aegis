import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan } from "../src/shop.ts";
import { buildDirection, looseReminders, shopPlan } from "../src/shop-plan.ts";
import { eid, specials } from "../src/context.ts";
const all = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
all.push(...specials(all));
const item = (n) =>
  all.find(
    (e) =>
      e.name === n && e.kind !== "hero" && (!e.hero || e.hero === "Hoodwink"),
  );
const offer = (name, cost, effect) => ({ entry: item(name), cost, effect });
const owned = ["Butterfly", "Daedalus", "Power Treads", "Dragon Lance"].map(
  item,
);
const row = (name, slot, empty) => ({
  slot,
  host: eid(item(name)),
  name,
  colors: Array(empty).fill("empty"),
  empty,
  bindings: [],
});
function make(input = {}, extra = {}) {
  const all = {
    hero: "Hoodwink",
    round: "shop",
    lives: 0,
    livesKnown: true,
    goldKnown: true,
    gold: 4908,
    offers: [offer("Extra life", 680), offer("Item Base Stats", 990)],
    owned,
    context: {},
    inventory: [],
    ...input,
  };
  const result = plan(all);
  return shopPlan({
    result,
    gold: all.gold,
    lives: all.lives,
    context: all.context,
    owned: all.owned,
    positions: all.positions,
    inventory: all.inventory,
    ...extra,
  });
}
const kinds = (p) => p.steps.map((s) => s.kind);

test("The final shop becomes one ordered plan with a balanced ledger", () => {
  const p = make(
    {
      context: { stage: "final" },
      positions: Object.fromEntries(owned.map((e, i) => ["slot" + i, eid(e)])),
      inventory: owned.map((e, i) =>
        row(e.name, "slot" + i, e.name === "Daedalus" ? 1 : 0),
      ),
    },
    {
      hud: {
        reroll: { cost: 190 },
        attackSpeed: 338,
        magicResistance: 50,
        loose: ["augment"],
      },
    },
  );
  assert(kinds(p).includes("life"));
  assert(kinds(p).includes("buy"));
  const stats = p.steps.find((s) => s.name === "Item Base Stats");
  assert.match(stats.socket, /Daedalus/);
  assert.equal(
    p.steps.reduce((n, s) => n + (s.cost ?? 0), 0) + p.remaining,
    4908,
  );
  if (kinds(p).includes("reroll")) assert.equal(kinds(p).at(-1), "reroll");
  assert(p.missed.some((m) => m.startsWith("Unused augment beside")));
  assert.deepEqual(p.build.slice(0, 2), [
    "338 attack speed",
    "50% magic resistance",
  ]);
  assert.deepEqual(p.hunt, [], "Nothing to hunt after the last shop");
});

test("Unread details are left out instead of guessed", () => {
  const p = make();
  assert(!kinds(p).includes("reroll"));
  assert.deepEqual(p.build, []);
  assert(!p.missed.some((m) => /beside your inventory/.test(m)));
  assert.doesNotMatch(JSON.stringify(p), /undefined|NaN/);
});

test("A free reroll is held for later when little gold is left", () => {
  const broke = make(
    { gold: 100, lives: 2, offers: [offer("Item Base Stats", 990)] },
    { hud: { reroll: { cost: 0, free: 1 } } },
  );
  assert(!kinds(broke).includes("reroll"));
  assert.match(broke.bank, /Hold your free reroll/);
  const rich = make(
    { gold: 3000, lives: 2, offers: [offer("Item Base Stats", 990)] },
    { hud: { reroll: { cost: 0, free: 1 } } },
  );
  assert.equal(kinds(rich).at(-1), "reroll");
  assert.equal(rich.steps.at(-1).cost, undefined);
});

test("A paid reroll never spends the gold for a first life", () => {
  const p = make(
    { gold: 600, offers: [offer("Extra life", 680)] },
    { hud: { reroll: { cost: 190 } } },
  );
  assert(!kinds(p).includes("reroll"));
  assert.match(p.headline, /Save/);
  assert.equal(p.remaining, 600);
});

test("Unread cards mark the plan and stop a reroll", () => {
  const p = make(
    { gold: 3000, lives: 2 },
    { hud: { reroll: { cost: 0, free: 1 } }, unsure: "Not compared: Pavise." },
  );
  assert.match(p.headline, /^Likely: /);
  assert.match(p.doubt, /Pavise/);
  assert(!kinds(p).includes("reroll"));
});

test("Two loose upgraders are counted once", () => {
  const p = make(
    {},
    { hud: { loose: ["Augment Upgrader", "Augment Upgrader"] } },
  );
  assert.equal(p.missed.filter((m) => /Upgrader/.test(m)).length, 1);
  assert(p.missed.some((m) => m.startsWith("2 unused Augment Upgrader")));
});

test("The first souvenir sets the build and what to hunt", () => {
  const book = JSON.parse(readFileSync("public/intelligence.json", "utf8"));
  const seed = item("Seed Repeater");
  const input = {
    hero: "Hoodwink",
    round: "shop",
    lives: 2,
    gold: 100,
    offers: [offer("Item Base Stats", 990)],
    owned: [seed, ...owned],
    context: { opener: eid(seed) },
    inventory: [],
    catalog: all,
    book,
  };
  const result = plan(input);
  const direction = buildDirection(result, "Seed Repeater");
  assert.equal(direction.name, "Seed Repeater");
  assert.match(direction.text, /^Chase .*Acorn Shot.* augments\.$/);
  const p = shopPlan({ ...input, result, opener: "Seed Repeater" });
  assert(p.hunt.some((h) => /^(Acorn Shot|Seed Repeater) augments: /.test(h)));
  assert.equal(buildDirection(result), undefined);
});

test("Loose augments keep a reminder in and out of a shop", () => {
  const hud = { loose: ["augment", "augment"] };
  const [open] = looseReminders({
    hud,
    inventory: [row("Daedalus", "slot0", 1)],
  });
  assert.equal(open.name, "Place your 2 augments");
  assert.match(open.text, /Daedalus, which has an open socket/);
  const [full] = looseReminders({
    hud,
    inventory: [row("Daedalus", "slot0", 0)],
  });
  assert.match(full.text, /All your sockets are full/);
  assert.deepEqual(looseReminders({ hud: { loose: [] }, inventory: [] }), []);
  assert.deepEqual(looseReminders({ inventory: [] }), []);
});

// Only the fields the reminders use, so each case is explicit.
const board = (extra = {}) => {
  const rank = (name, cost) => ({
    entry: item(name),
    cost,
    score: 60,
    reasons: [],
  });
  const ranked = [
    rank("Wind Lace", 225),
    rank("Chasm Stone", 900),
    rank("Eul's Scepter of Divinity", 2028),
  ];
  return {
    ranked,
    picks: [rank("Ogre Axe", 1000)].map((r) => ({
      ...r,
      effect: "Damage -10",
    })),
    remaining: 1000,
    targets: [],
    ...extra,
  };
};
const reminder = (result, loose = ["augment"], hud = {}) =>
  looseReminders({
    hud: { loose, ...hud },
    inventory: [row("Boots of Speed", "slot0", 0)],
    result,
  })[0].text;

test("With every socket full and gold to spare, a cheap item is named", () => {
  assert.match(
    reminder(board()),
    /Wind Lace \(225\) should come with an open one/,
  );
  // A paid reroll in the plan comes out of the same gold.
  assert.doesNotMatch(
    reminder(board({ remaining: 400 }), ["augment"], { reroll: { cost: 190 } }),
    /Wind Lace/,
  );
});

test("A reminder never spends gold the plan is holding", () => {
  const euls = "Eul's Scepter of Divinity";
  for (const held of [
    { target: { entry: item(euls), cost: 2028, score: 90, reasons: [] } },
    { route: { goals: [], reserve: { name: euls, gold: 1000, reason: "" } } },
    { route: { goals: [], pin: { name: euls, cost: 2028, shortfall: 1028 } } },
  ]) {
    const text = reminder(board(held));
    assert.doesNotMatch(text, /Wind Lace|Chasm Stone/);
    assert.match(text, /Save for Eul's Scepter of Divinity first/);
  }
  // Nothing planned means the plan says to save, so nothing is sold here.
  assert.doesNotMatch(reminder(board({ picks: [] })), /Wind Lace|Chasm Stone/);
  // An item the plan buys anyway can still be the one with room.
  const planned = board({
    picks: [board().ranked[1]],
    target: { entry: item(euls), cost: 2028, score: 90, reasons: [] },
  });
  assert.match(reminder(planned), /Chasm Stone \(900\)/);
});

test("Two loose augments are addressed as two", () => {
  const two = ["augment", "augment"];
  const spot = looseReminders({
    hud: { loose: two },
    inventory: [row("Daedalus", "slot0", 1)],
  })[0].text;
  assert.match(spot, /^Hover each one/);
  assert.match(reminder(board({ picks: [] }), two), /socket for them/);
  assert.match(reminder(board({ picks: [] })), /socket for it/);
  const p = make({}, { hud: { loose: two } });
  assert(p.missed.some((m) => m.startsWith("2 unused augments beside")));
  assert(!p.missed.some((m) => /Hover it|for it\b/.test(m)));
});

test("Buying every missing part becomes buying the finished item", () => {
  const p = (gold) =>
    make({
      hero: "Dawnbreaker",
      gold,
      lives: 1,
      context: { stage: "wave" },
      owned: [item("Boots of Speed"), item("Blitz Knuckles")],
      offers: [
        offer("Monkey King Bar", 4500),
        {
          ...offer("Demon Edge", 2450),
          effect: "Celestial Hammer · Cooldown -10% / Mana cost -7%",
        },
        {
          ...offer("Quarterstaff", 1150),
          effect: "Solar Guardian · Landing damage +40",
        },
      ],
    }).steps.filter((s) => s.kind === "buy");
  const [whole, ...rest] = p(5400);
  assert.equal(whole.name, "Monkey King Bar");
  assert.match(whole.note, /augments on Demon Edge and Quarterstaff/);
  assert.deepEqual(rest, []);
  assert(!p(4000).some((s) => s.name === "Monkey King Bar"));
});

test("The reroll and unread cards are always part of the plan data", () => {
  const unread = ["Platemail: couldn’t read the price."];
  const p = make(
    { gold: 100, lives: 2, offers: [offer("Item Base Stats", 990)] },
    { hud: { reroll: { cost: 0, free: 1 } }, unread },
  );
  assert.deepEqual(p.unread, unread);
  assert.equal(p.reroll.free, true);
  assert.equal(p.reroll.use, false);
  assert.match(p.reroll.text, /Hold your free reroll/);
  assert.equal(p.doubt, undefined);
  assert.equal(make().reroll, undefined);
});
test("Sockets that were not read are never called full", () => {
  const text = reminder(board({ unseen: ["Mekansm", "Arcane Boots"] }));
  assert.equal(
    text,
    "No open socket seen yet. Check Mekansm and Arcane Boots.",
  );
  // A seventh item would sit in the backpack with its socket.
  assert.doesNotMatch(reminder(board({ equipped: 6 })), /Wind Lace/);
});
test("No further augment is bought while others wait for a socket", () => {
  const hoodwink = all.find(
    (e) => e.kind === "ability" && e.hero === "Hoodwink",
  );
  const input = (loose, empty) => ({
    hero: "Hoodwink",
    round: "shop",
    lives: 3,
    livesKnown: true,
    goldKnown: true,
    gold: 3000,
    loose,
    owned,
    context: {},
    inventory: owned.map((e, i) => row(e.name, "slot" + i, i ? 0 : empty)),
    offers: [{ entry: hoodwink, cost: 495, effect: "Damage +50" }],
  });
  const score = (...args) => plan(input(...args)).ranked[0];
  assert.equal(score(1, 0).score, 0);
  assert.match(score(2, 1).reasons[0], /Place your 2 unused augments first/);
  assert(score(1, 2).score > 0, "There is room for both");
  assert(score(0, 1).score > 0);
  assert(score(undefined, 1).score > 0);
});
test("An upgrade that opens a slot comes with the item waiting for it", () => {
  const gear = [
    "Kaya",
    "Chainmail",
    "Eul's Scepter of Divinity",
    "Headdress",
    "Perseverance",
    "Arcane Boots",
  ].map(item);
  const locket = all.find(
    (e) => e.kind === "souvenir" && e.name === "Serpent Locket",
  );
  const result = plan({
    hero: "Venomancer",
    round: "shop",
    lives: 3,
    livesKnown: true,
    goldKnown: true,
    gold: 2458,
    catalog: all,
    owned: [...gear, locket],
    positions: Object.fromEntries(gear.map((e, i) => [i, eid(e)])),
    context: { opener: eid(locket) },
    offers: [
      offer("Mekansm", 876),
      offer(
        "Blades of Attack",
        567,
        "Snakekiss · Bonus attack speed +6 / Bonus move speed +6%",
      ),
    ],
  });
  assert.deepEqual(result.picks.map((r) => r.entry.name).sort(), [
    "Blades of Attack",
    "Mekansm",
  ]);
  assert.match(
    result.picks.find((r) => r.entry.name === "Mekansm").reasons.join(" "),
    /Opens a slot for Blades of Attack/,
  );
});
