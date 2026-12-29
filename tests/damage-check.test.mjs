import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { damageCheck } from "../src/damage-check.ts";
import { completedRuns } from "../src/run-journal.ts";
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const book = read("../src/damage-book.json");
const run = {
  hero: "Dawnbreaker",
  outcome: "Loss",
  damage: "313565",
  boss: "22636",
  level: 25,
};

test("the lost Dawnbreaker run is low in both counts", () => {
  const [all, boss] = damageCheck(run);
  assert.equal(all.below, 0);
  assert.equal(all.verdict, `Less than all ${all.of} winners`);
  assert(all.lost < all.middle);
  assert.equal(boss.verdict, "More than 3 of 13 winners");
  assert.equal(boss.lost, undefined);
});
test("runs that ended early, unknown results and missing counts stay out", () => {
  assert.deepEqual(damageCheck({ ...run, level: 20 }), []);
  assert.deepEqual(damageCheck({ ...run, level: undefined }), []);
  assert.deepEqual(damageCheck({ ...run, outcome: "Result unknown" }), []);
  assert.deepEqual(damageCheck({ ...run, damage: "", boss: "" }), []);
  assert.equal(damageCheck({ ...run, damage: "" }).length, 1);
});
test("a win needs no level and can beat every winner", () => {
  const [all] = damageCheck({
    ...run,
    outcome: "Win",
    level: undefined,
    damage: "99000000",
  });
  assert.equal(all.verdict, `More than all ${all.of} winners`);
  assert.equal(all.lost, undefined);
});
test("every Midway hero has enough sorted figures", () => {
  const heroes = read("../reference/midway/catalog.json").filter(
    (e) => e.kind === "hero",
  );
  assert.equal(heroes.length, 31);
  for (const { name } of heroes)
    for (const [key, least] of [
      ["win", 30],
      ["boss", 10],
      ["loss", 10],
    ]) {
      const rows = book[name][key];
      assert(rows.length >= least, name + " " + key);
      assert.deepEqual(
        rows,
        [...rows].sort((a, b) => a - b),
      );
    }
});
test("the final level comes from Dota's feed", () => {
  const entries = ["midway", "dota"].flatMap((c) =>
    read(`../reference/${c}/catalog.json`).map((e) => ({
      ...e,
      collection: c,
    })),
  );
  const rows = completedRuns(read("run-endings.json"), entries);
  assert(rows.length && rows.every((r) => Number.isInteger(r.level)));
});
