import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readScoreboard, ScoreWatch, withScore } from "../src/scoreboard.ts";

// Words Windows OCR found on a real scoreboard. Player names and the match ID
// were taken out.
const scan = JSON.parse(
  readFileSync(new URL("scoreboard.json", import.meta.url)),
);
const heroes = JSON.parse(readFileSync("reference/midway/catalog.json", "utf8"))
  .filter((e) => e.kind === "hero")
  .map((e) => e.name);
const id = "9000000815";
const hoodwink = {
  damage: "1140620",
  boss: "65972",
  kills: "971",
  taken: "55085",
};
const change = (from, to) => ({
  ...scan,
  words: scan.words.map((w) => (w.text === from ? { ...w, text: to } : w)),
});

test("Reads each hero’s own column from a real scoreboard", () => {
  const board = readScoreboard(scan, heroes);
  assert.equal(board.match, id);
  assert.deepEqual([...board.heroes.keys()].sort(), [
    "Axe",
    "Hoodwink",
    "Lina",
    "Spirit Breaker",
  ]);
  assert.deepEqual(board.heroes.get("Hoodwink"), hoodwink);
  // OCR split this one into "71" and ",951".
  assert.equal(board.heroes.get("Lina").taken, "71951");
  assert.equal(board.heroes.get("Spirit Breaker").kills, "1274");
});

test("A damaged number or a missing match ID is never filled in", () => {
  const board = readScoreboard(change("1,140,620", "1,14,620"), heroes);
  assert.equal(board.heroes.get("Hoodwink").damage, undefined);
  assert.equal(board.heroes.get("Hoodwink").boss, "65972");
  assert.equal(readScoreboard(change(id, "chat"), heroes), undefined);
  assert.equal(readScoreboard({ words: [] }, heroes), undefined);
});

test("Two scans in a row must agree, for the right match only", () => {
  const board = readScoreboard(scan, heroes);
  const off = readScoreboard(change("65,972", "65,872"), heroes);
  const watch = new ScoreWatch(id, "Hoodwink");
  assert.equal(watch.step(off), false);
  assert.deepEqual(watch.score, {});
  assert.equal(watch.step(board), false);
  assert.equal(watch.score.boss, undefined);
  assert.equal(watch.step(board), true);
  assert.deepEqual(watch.score, hoodwink);
  const other = new ScoreWatch("9000000816", "Hoodwink");
  other.step(board);
  other.step(board);
  assert.deepEqual(other.score, {});
});

test("Numbers typed by hand stay. Only blanks are filled", () => {
  const run = { matchId: id, damage: "5", boss: "", kills: "", taken: "" };
  assert.deepEqual(withScore(run, { [id]: hoodwink }), {
    ...run,
    ...hoodwink,
    damage: "5",
  });
  assert.equal(
    withScore({ ...run, matchId: "1" }, { [id]: hoodwink }).boss,
    "",
  );
});
