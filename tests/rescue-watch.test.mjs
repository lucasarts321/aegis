import { test } from "node:test";
import assert from "node:assert/strict";
import { RescueWatch } from "../src/rescue-watch.ts";

const tubby = {
  npc: "Tubby",
  reliable: true,
  choices: [{ name: "Take the Gold", effect: "+500 gold" }],
};
const changed = {
  ...tubby,
  choices: [{ name: "Take the Gold", effect: "+400 gold" }],
};

test("rescue advice needs two matching reads, republishing only after a change", () => {
  const gate = new RescueWatch();
  assert.equal(gate.step(undefined, 0), undefined);
  assert.equal(gate.step(tubby, 500), null);
  assert.deepEqual(gate.step(structuredClone(tubby), 1000), tubby);
  assert.equal(gate.step(tubby, 1500), undefined);
  assert.equal(gate.step(changed, 2000), null);
  assert.equal(gate.step(changed, 2500), changed);
  assert.equal(gate.step(undefined, 3000), null);
  assert.equal(gate.step(undefined, 3500), undefined);
  assert.equal(gate.step(changed, 4000), null);
  assert.equal(gate.reset(), true);
  assert.equal(gate.step(changed, 4500), null);
});

test("stale, repeated or invalid timestamps cannot validate rescue advice", () => {
  const gate = new RescueWatch();
  for (const t of [10, 10, 8, 2020, NaN, 2100])
    assert.equal(gate.step(tubby, t), null);
  assert.equal(gate.step(tubby, 2600), tubby);
  assert.equal(gate.step(tubby, 5000), null);
  const partial = { ...tubby, reliable: false };
  assert.equal(gate.step(partial, 5500), null);
  assert.equal(gate.step(partial, 6000), partial);
});
