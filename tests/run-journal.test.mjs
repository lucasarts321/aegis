import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { completedRuns, combineJournal } from "../src/run-journal.ts";
const entries = ["dota", "midway"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((row) => ({ ...row, collection })),
);
const matchId = "123456789";
const map = {
  name: "camp",
  matchid: matchId,
  game_state: "DOTA_GAMERULES_STATE_POST_GAME",
  win_team: "dire",
  clock_time: 1209,
};
const data = {
  map,
  hero: { name: "npc_dota_hero_dawnbreaker", level: 11 },
  player: { last_hits: 325, kills: 0, deaths: 9, hero_damage: 0 },
  gold: 0,
  items: { slot4: { name: "item_pipe" }, slot5: { name: "item_phase_boots" } },
};
const row = { data, matchId, start: 123000, session: 123000, end: 123123 };
const [captured] = completedRuns([row], entries);
test("GSI Midway loss keeps true counters but never treats last hits or regular hero damage as a score", () => {
  assert.equal(captured.hero, "Dawnbreaker");
  assert.equal(captured.outcome, "Loss");
  assert.equal(captured.deaths, "9");
  assert.ok(captured.gear.some((id) => id.endsWith("/pipe")));
  assert.ok(captured.gear.some((id) => id.endsWith("/phase_boots")));
  assert.match(captured.notes, /0 gold/);
  assert.match(captured.source, /20m 09s/);
  for (const k of ["kills", "boss", "taken", "damage"])
    assert.equal(captured[k], "");
});
test("No menu, ordinary Dota, partial gameplay, unsupported hero or unrelated match is logged", () => {
  const other = [
    { ...row, matchId: "123" },
    { ...row, data: {} },
    { ...row, data: { ...data, hero: { name: "unknown" } } },
    ...[
      { name: "dota" },
      { game_state: "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS" },
      { game_state: null },
      { matchid: 0 },
    ].map((m) => ({ ...row, data: { ...data, map: { ...map, ...m } } })),
  ];
  assert.deepEqual(completedRuns(other, entries), []);
});
test("GSI logged wins require a confirmed winner, and missing fields stay unknown", () => {
  const run = (team) =>
    completedRuns(
      [
        {
          ...row,
          data: {
            map: { ...map, win_team: team },
            hero: { id: 135 },
            player: { deaths: 0 },
          },
        },
      ],
      entries,
    )[0];
  assert.equal(run("radiant").outcome, "Win");
  assert.equal(run("radiant").deaths, "0");
  assert.equal(run("none").outcome, "Result unknown");
  assert.equal(run().outcome, "Result unknown");
});
test("An existing review, including an older saved copy, outranks telemetry. Deletions stay hidden", () => {
  const review = { ...captured, id: "older-date-ID", damage: "90000" };
  const local = { ...review, matchId: undefined, notes: "My notes" };
  const manual = { ...local, id: undefined };
  const out = combineJournal([manual, local], [review], [captured], new Set());
  assert.equal(out.automatic.length, 0);
  assert.equal(out.saved.length, 2);
  assert.equal(out.saved[1].matchId, matchId);
  assert.equal(out.saved[1].notes, "My notes");
  const hidden = combineJournal([], [review], [captured], new Set([review.id]));
  assert.deepEqual([hidden.saved, hidden.automatic], [[], []]);
  assert.equal(
    combineJournal([], [], [captured, captured], new Set()).automatic.length,
    1,
  );
});
