import assert from "node:assert/strict";
import test from "node:test";
import { SocketWatch, socketPlan, socketIdentity } from "../src/sockets.ts";

const id = (k) => "midway/item/" + k;
const pers = id("pers"),
  mage = id("mage_slayer"),
  ring = id("ring_of_health"),
  orb = id("orb_of_venom"),
  boots = id("boots");
const lib = new Map(
  [
    [pers, "Perseverance"],
    [mage, "Mage Slayer"],
    [ring, "Ring of Health"],
    [id("void_stone"), "Void Stone"],
    [id("cloak"), "Cloak"],
    [orb, "Orb of Venom"],
    [boots, "Boots"],
  ].map(([h, name]) => [h, { kind: "item", name, key: h.split("/").pop() }]),
);
const card = (index, effect, tier = "Uncommon", curse = "none") => ({
  slot: -1,
  index,
  tier,
  curse,
  effect,
  complete: true,
});
const dmg = card(0, "Acorn Shot · Bonus damage +90 / Base damage +10%"),
  bounce = card(1, "Acorn Shot · Bounce count +2"),
  negative = card(2, "Eldritch · Spell amplification -2%", "Eldritch", "full"),
  run = card(3, "Scurry · Buff duration +3", "Legendary");
const offer = {
  host: pers,
  parts: [
    { host: ring, roll: dmg },
    { host: id("void_stone"), roll: bounce },
  ],
};
const upgrade = {
  host: mage,
  parts: [
    { host: pers, owned: true },
    { host: id("cloak"), roll: negative },
    { host: id("blades_of_attack") },
    { host: orb, roll: run },
  ],
};
const blue = ["blue", "blue"],
  grid = [...blue, "red", "yellow", "empty"];
const position = (host, slot = 0) => (host ? { [slot]: host } : {});
const frame = (host, colors = [], patch = {}, slot = 0, rims = []) => ({
  focus: "same",
  cards: [],
  icons: host
    ? [
        {
          slot,
          host,
          colors,
          redRims: rims,
          occupied: colors.filter((c) => c !== "empty").length,
          empty: colors.filter((c) => c === "empty").length,
        },
      ]
    : [],
  ...patch,
});
const shop = (b) => frame(null, [], { bundles: [b] });
function harness() {
  const reader = new SocketWatch();
  let t = 0;
  const step = (f, pos = {}, seconds = 0.5) =>
    reader.step(f, pos, lib, (t += seconds));
  const twice = (f, pos) => {
    step(f, pos);
    return step(f, pos)[0];
  };
  const start = () => {
    twice(shop(offer));
    return twice(frame(pers, blue), position(pers));
  };
  const build = () => {
    start();
    twice(shop(upgrade), position(pers));
    return twice(frame(mage, grid, {}, 3), position(mage, 3));
  };
  return { step, twice, start, build };
}
test("A confirmed purchase remembers component effects without assigning identical colors by order", () => {
  const h = harness(),
    row = h.start();
  assert.deepEqual(row.bindings, []);
  assert.deepEqual(
    row.memory.unassigned.map((x) => x.effect),
    [dmg.effect, bounce.effect],
  );
  assert.deepEqual(
    socketPlan([row], lib, {}, undefined, [bounce.effect]).augments,
    [bounce.effect, dmg.effect],
  );
  const prev = JSON.stringify(row);
  const next = h.step(
    frame(pers, blue, { cards: [{ ...bounce, slot: 0, index: 0 }] }),
    position(pers),
  )[0];
  assert.deepEqual(next.effects, [bounce.effect, dmg.effect]);
  assert.equal(next.memory.unassigned.length, 0);
  assert.equal(JSON.stringify(row), prev);
  assert.equal(
    socketIdentity([next]),
    socketIdentity(h.step(frame(pers, blue), position(pers))),
  );
});
test("Upgrade carries two effects through a gear change, then a validated obscured hover resolves socket order", () => {
  const h = harness(),
    row = h.build();
  assert.deepEqual(row.memory.lineage, [
    "Ring of Health",
    "Void Stone",
    "Perseverance",
    "Cloak",
    "Orb of Venom",
  ]);
  assert.equal(row.memory.unassigned.length, 2);
  assert.deepEqual(
    row.bindings.map((b) => b.index),
    [2, 3],
  );
  assert.ok(
    row.memory.unassigned.every((b) => b.source.includes("Perseverance")),
  );
  const pos = position(mage, 3),
    cards = [dmg, bounce, negative, run].map((c) => ({ ...c, host: row.name }));
  const panel = {
    complete: true,
    host: row.name,
    occupied: 4,
    empty: 1,
    cards,
  };
  assert.equal(h.twice(frame(null, [], { obscured: panel }), pos), undefined);
  const after = h.twice(frame(mage, grid, {}, 3), pos);
  assert.deepEqual(
    after.effects,
    cards.map((c) => c.effect),
  );
  assert.equal(after.memory.unassigned.length, 0);
  assert.equal(after.curse, "full");
  assert.ok(after.bindings.every((b) => b.source === "Item tooltip"));
  assert.equal(
    after.memory.events.filter((e) => e.kind === "upgraded").length,
    1,
  );
  assert.ok(after.memory.events.every((e) => e.at <= after.seen));
});
test("No guessed inheritance from incomplete, conflicting, stale or teammate offers", () => {
  for (const setup of [
    (h) => h.step(shop(offer)),
    (h) => h.twice(shop({ ...offer, parts: offer.parts.slice(1) })),
    (h) => h.twice({ ...shop(offer), focus: "other" }),
    (h) => h.twice({ ...shop(offer), bundles: [offer, offer] }),
    (h) => {
      h.twice(shop(offer));
      for (let i = 0; i < 5; i++) h.step(frame(), {}, 3);
    },
    (h) => {
      h.twice(shop(offer));
      h.step(
        shop({ ...offer, parts: [offer.parts[0], { host: id("void_stone") }] }),
      );
    },
  ]) {
    const h = harness();
    setup(h);
    const result = h.twice(frame(pers, blue), position(pers));
    assert.deepEqual([...result.bindings, ...result.memory.unassigned], []);
  }
  const h = harness();
  h.twice(shop(offer));
  assert.equal(
    h.twice(frame(pers, ["red", "green"]), position(pers)).memory.unassigned
      .length,
    0,
  );
});
test("Only unique gear survives slot or backpack changes. Sale, reset, or time gap drops it", () => {
  for (const lose of [
    (h) => h.step(frame()),
    (h) => h.step(frame(), undefined, 5),
    (h) => h.step(frame(), { 0: pers, 1: pers }),
    (h) => h.step(frame(), position(boots)),
    (h) => h.step(frame(), null),
  ]) {
    const h = harness();
    h.start();
    h.step(frame(), position(pers, 6));
    const moved = h.twice(frame(pers, blue, {}, 2), position(pers, 2));
    assert.equal(moved.memory.unassigned.length, 2);
    assert.equal(moved.memory.events.at(-1).kind, "moved");
    lose(h);
    const rebought = h.twice(frame(pers, blue), position(pers));
    assert.deepEqual(rebought.memory.unassigned, []);
  }
});
test("The hidden tooltip cache rejects single, expired, inconsistent and foreign evidence", () => {
  const p = {
    host: "Perseverance",
    occupied: 2,
    empty: 0,
    complete: true,
    cards: [{ ...bounce, host: "Perseverance" }],
  };
  for (const patch of [
    { once: true },
    { late: true },
    { focus: "other" },
    { occupied: 3 },
    { complete: false },
    { slot: 1 },
  ]) {
    const h = harness(),
      pos = position(pers);
    const hidden = frame(null, [], {
      focus: patch.focus ?? "same",
      obscured: { ...p, ...patch },
    });
    h.step(hidden, pos);
    if (!patch.once) h.step(hidden, pos);
    if (patch.late) {
      h.step(frame(), pos, 3);
      h.step(frame(), pos, 2);
    }
    const row = h.twice(
      frame(pers, blue, {}, patch.slot ?? 0),
      position(pers, patch.slot ?? 0),
    );
    assert.equal(row.bindings.length, 0);
  }
});
test("A signed selection with a single disappearing rim preserves the positive part alone", () => {
  const h = harness(),
    pos = position(boots);
  const effect = "Seed Repeater · Acorn Shot chance +12%";
  const withCurse = frame(
    boots,
    ["yellow"],
    {
      cards: [
        {
          ...card(0, effect + " / Agility -12", "Legendary", "attached"),
          slot: 0,
        },
      ],
    },
    0,
    [0],
  );
  h.twice(withCurse, pos);
  const clear = h.twice(frame(boots, ["yellow"]), pos);
  assert.deepEqual(clear.effects, [effect]);
  assert.equal(clear.curse, "none");
  assert.equal(clear.memory.events.at(-1).kind, "cleansed");
  assert.deepEqual(h.twice(frame(boots, ["purple"]), pos).effects, []);
});
