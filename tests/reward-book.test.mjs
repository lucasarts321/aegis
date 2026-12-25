import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { visits, addVisit } from "../scripts/reward-book.mjs";
const opener = "Seed Repeater";
function player() {
  const prefix = "item_dark_carnival_relic_";
  const door = {
    option: prefix + "seed_repeater",
    item: prefix + "seed_repeater",
  };
  const options = [
    { option: "buy", item: prefix + "conifer_caltrops" },
    { option: "buy_second", item: prefix + "blade_dance" },
    { option: "souvenir_augment", item: null },
  ];
  return {
    dialogs: [
      { round: 0, npc: "DoorPrize", offered: [door], picked: door },
      { round: 4, npc: "SouvenirDealer", offered: options, picked: options[2] },
      { round: 9, npc: "SouvenirDealer", offered: options, picked: options[1] },
    ],
    shop: Array.from({ length: 12 }, (_, i) => ({
      round: i + 1,
      bought: [],
      lto_bought: [],
    })),
  };
}
const rounds = (p) => visits(p, opener).map((x) => x.round);
test("Only a recorded roll leaves a known single opener for round 9", () => {
  const p = player();
  assert.deepEqual(rounds(p), [4, 9]);
  p.dialogs[1].picked = p.dialogs[1].offered[0];
  assert.deepEqual(rounds(p), [4]);
  p.dialogs.splice(1, 1);
  assert.deepEqual(rounds(p), []);
});
test("Exclude intervening souvenirs and incomplete shop evidence without reading future purchases", () => {
  const p = player();
  p.shop[10].lto_bought.push(12374);
  p.final = { relics: [{ relic: "later" }] };
  assert.deepEqual(rounds(p), [4, 9]);
  p.shop[6].lto_bought.push(12374);
  assert.deepEqual(rounds(p), [4]);
  p.shop.shift();
  assert.deepEqual(rounds(p), []);
  const q = player();
  q.dialogs.push({
    npc: "Mystery",
    round: 5,
    picked: { option: "random_souvenir" },
  });
  assert.deepEqual(rounds(q), [4]);
});
test("Reject duplicate, misattributed, incomplete, and unconfirmed choices", () => {
  const p = player();
  assert.deepEqual(visits(p, "Yurnero's Katana"), []);
  p.dialogs[1].picked = { option: "buy", item: "unrecognized" };
  assert.deepEqual(rounds(p), []);
  p.dialogs[1].picked = p.dialogs[1].offered[0];
  p.dialogs[1].offered.pop();
  assert.deepEqual(rounds(p), []);
  const q = player();
  q.dialogs.push(q.dialogs[1]);
  assert.deepEqual(rounds(q), []);
});
test("Roll counts once for each named alternative and a named pick only for its own pair", () => {
  const pairs = new Map(),
    [roll, pick] = visits(player(), opener);
  addVisit(pairs, "Hoodwink", opener, roll, true);
  addVisit(pairs, "Hoodwink", opener, { ...pick, round: 4 }, false);
  assert.deepEqual(
    [...pairs.values()].map((x) => [x.name, x.choose, x.roll]),
    [
      ["Conifer Caltrops", [0, 0], [1, 0]],
      ["Yurnero's Katana", [0, 1], [1, 0]],
    ],
  );
});
test("Packaged dealer and NPC counts are unique and fit the available sample", () => {
  const load = (file) =>
    JSON.parse(
      readFileSync(new URL("../public/" + file + ".json", import.meta.url)),
    );
  const { meta, pairs, events } = load("rewards"),
    archive = load("intelligence");
  const groups = new Map(
    archive.cohorts.map((g) => [[g.hero, g.opener].join("|"), g]),
  );
  assert.equal(meta.matches * 4, meta.builds);
  assert.equal(new Set(pairs.map((x) => x.hero)).size, 31);
  const keys = new Set();
  for (const { hero, opener, round, name, choose, roll } of pairs) {
    const key = [hero, opener, round, name].join("|");
    assert(!keys.has(key));
    keys.add(key);
    assert([4, 9].includes(round) && name !== opener);
    for (const counts of [choose, roll]) {
      assert.equal(counts.length, 2);
      assert(
        counts.every((n) => Number.isSafeInteger(n) && n >= 0) &&
          counts.some(Boolean),
      );
    }
    // The equipment and augment updater can publish a newer snapshot.
    if (archive.meta.date === meta.date) {
      const g = groups.get([hero, opener].join("|"));
      assert(
        g && choose[0] + roll[0] <= g.wins && choose[1] + roll[1] <= g.late,
      );
    }
  }
  assert(events.length > 0);
  for (const { npc, round, option, offered, picked } of events) {
    const key = [npc, round, option].join("|");
    assert(!keys.has(key));
    keys.add(key);
    assert(offered > 0 && picked >= 0 && picked <= offered);
  }
});
