import test from "node:test";
import assert from "node:assert/strict";
import { openers, winningItems } from "../src/hero-facts.ts";
const cohort = (hero, opener, wins, losses) => ({
  hero,
  opener,
  wins,
  losses,
  late: 0,
  rolls: [],
});
test("first souvenirs rank by win rate, without tiny samples", () => {
  const book = {
    cohorts: [
      cohort("Axe", "Common", 300, 700),
      cohort("Axe", "Strong", 120, 180),
      cohort("Axe", "Lucky", 9, 1),
      cohort("Lina", "Other", 500, 0),
    ],
  };
  const facts = openers(book, "Axe");
  assert.deepEqual(
    facts.best.map((o) => o.name),
    ["Strong", "Common"],
  );
  assert.equal(facts.runs, 1310);
  assert.equal(facts.rate, 429 / 1310);
  assert.deepEqual(openers(undefined, "Axe").best, []);
});
test("item list keeps only items that lean towards wins", () => {
  assert.equal(winningItems("Arc Warden")[0], "dc_trident");
  assert(!winningItems("Arc Warden", 99).includes("manta"));
  assert.deepEqual(winningItems("Nobody"), []);
});
