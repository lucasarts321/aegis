import assert from "node:assert/strict";
import test from "node:test";
import { rescueAdvice } from "../src/rescue-advice.ts";
import { eid } from "../src/context.ts";

const tubby = {
  npc: "Tubby",
  reliable: true,
  choices: [
    { name: "Grow Augment", effect: "+25% max HP / -15 movement speed" },
    { name: "Shrink Augment", effect: "+65 movement speed / -10% max HP" },
    { name: "Take the Gold", effect: "+500 gold" },
  ],
};
const pogo = {
  npc: "Pogo",
  reliable: true,
  choices: [
    { name: "Random Augment", effect: "Random augment and rarity" },
    { name: "Augment Upgrader", effect: "+1 rarity" },
    { name: "2 Augment Cleansers", effect: "2 Eldritch cleanses" },
  ],
};
function item(key, name) {
  return { collection: "midway", kind: "item", key, name };
}
const helm = item("headdress", "Headdress");
const boots = item("boots", "Boots of Speed");
const basis = {
  context: { stage: "wave" },
  lives: 1,
  gold: 695,
  hero: "Dawnbreaker",
  gear: [helm, boots],
  inventory: [{ slot: 0, host: eid(helm), empty: 1 }],
};
const decide = (patch = {}) => rescueAdvice(tubby, { ...basis, ...patch });

test("Tubby favors health for the front line, with the displayed drawback and an explicit socket check", () => {
  const call = decide();
  assert.equal(call.pick, "Grow Augment");
  assert.equal(call.title, "Take Grow Augment");
  assert.match(call.detail, /\+25% max HP \/ -15 movement speed/);
  assert.match(decide({ lives: 0 }).detail, /No spare lives/);
  const unseen = decide({ inventory: [] });
  assert.equal(unseen.title, "Check Grow Augment");
  assert.match(unseen.detail, /free socket/);
  assert.equal(
    decide({ inventory: [{ host: eid(helm), slot: 7, empty: 1 }] }).title,
    unseen.title,
  );
  assert.deepEqual(
    rescueAdvice({ ...tubby, choices: tubby.choices.toReversed() }, basis),
    call,
  );
});

test("Tubby prefers gold when every active item is full, and preserves the real quote", () => {
  const inventory = basis.gear.map((e, slot) => ({
    host: eid(e),
    slot,
    empty: 0,
  }));
  const result = decide({ inventory });
  assert.equal(result.pick, "Take the Gold");
  assert.match(result.detail, /\+500 gold.*1,195 gold/);
  assert.equal(
    decide({ context: { fullSockets: basis.gear.map(eid) } }).pick,
    result.pick,
  );
  assert.notEqual(
    decide({ inventory: inventory.slice(0, 1) }).pick,
    result.pick,
  );
  assert.equal(
    decide({ inventory, gold: undefined }).detail.includes("would leave"),
    false,
  );
});

test("Shrink needs spare lives, a wave role and a mobility gap", () => {
  const wave = { hero: "Hoodwink", gear: [helm], lives: 2 };
  const fast = decide(wave);
  assert.equal(fast.pick, "Shrink Augment");
  assert.match(fast.detail, /\+65 movement speed \/ -10% max HP/);
  for (const patch of [
    { lives: 0 },
    { lives: undefined },
    { gear: [helm, boots] },
    { context: { stage: "boss" } },
    { context: { need: "tank" } },
  ])
    assert.equal(decide({ ...wave, ...patch }).pick, "Grow Augment");
});

test("Incomplete or unverified rescue cards cannot produce an automatic pick", () => {
  for (const event of [pogo, tubby]) {
    assert.equal(
      rescueAdvice({ ...event, reliable: false }, basis).pick,
      undefined,
    );
    assert.equal(
      rescueAdvice({ ...event, choices: event.choices.slice(1) }, basis).pick,
      undefined,
    );
  }
  const wrong = structuredClone(tubby);
  wrong.choices[1].effect = "+65 movement speed / +10% max HP";
  assert.equal(rescueAdvice(wrong, basis).pick, undefined);
});

test("Pogo respects active verified targets and never recommends erasing a full Eldritch roll", () => {
  const socket = {
    host: eid(helm),
    total: 2,
    useful: 1,
    core: "Gleaming Hammer",
    open: true,
    upgradable: true,
    charge: false,
    curse: "attached",
  };
  const plan = (patch) =>
    rescueAdvice(pogo, { ...basis, socket: { ...socket, ...patch } });
  assert.equal(plan({}).pick, "2 Augment Cleansers");
  assert.match(plan({}).detail, /Headdress/);
  assert.match(plan({ curse: "none" }).detail, /Gleaming Hammer/);
  for (const patch of [
    { host: "old" },
    { curse: "full" },
    { curse: "unknown" },
    { total: 0 },
  ])
    assert.match(plan(patch).title, /later/);
});
