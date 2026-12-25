import test from "node:test";
import assert from "node:assert/strict";
import { appStatus } from "../src/status.ts";

const base = {
  desktop: true,
  auto: true,
  status: "Listening for Dota",
  unconfirmed: false,
  live: false,
  ended: false,
  watch: false,
  sharing: false,
  delivery: "",
};
const label = (change) => appStatus({ ...base, ...change }).label;

test("The status button names the one thing to fix first", () => {
  assert.equal(label({}), "Shop reading paused");
  assert.equal(label({ watch: true }), "Ready");
  assert.equal(label({ live: true }), "Live, shop reading paused");
  assert.equal(label({ live: true, watch: true }), "Live");
  const phone = { live: true, watch: true, sharing: true };
  assert.equal(label({ ...phone, delivery: "synced" }), "Live, phone synced");
  assert.equal(label({ ...phone, delivery: "offline" }), "Live, phone offline");
  assert.equal(label({ ended: true }), "Run complete");
});

test("A broken feed outranks a live run, and a paused one outranks both", () => {
  const live = { live: true, watch: true, problem: "Port in use" };
  assert.equal(label(live), "Dota feed needs attention");
  assert.equal(label({ ...live, auto: false }), "Live sync paused");
  assert.equal(label({ ...live, desktop: false }), "Manual planning");
});
