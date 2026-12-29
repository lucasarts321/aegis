import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeSignal } from "../src/live.ts";
import {
  DraftWatch,
  draftPicks,
  lockedHeroes,
  pairWith,
  pickReason,
  readDraft,
  rememberLocked,
} from "../src/draft.ts";
import { pictures, pixels, scan } from "./draft-frames.mjs";

const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(readFileSync(`reference/${collection}/catalog.json`, "utf8")).map(
    (e) => ({ ...e, collection }),
  ),
);
const heroes = entries.filter(
  (e) => e.kind === "hero" && e.collection === "midway",
);
const names = heroes.map((e) => e.name);
const read = async (name) =>
  readDraft(await scan(name), await pixels(name), heroes);
const lockedThen = [
  "Dazzle",
  "Invoker",
  "Kez",
  "Largo",
  "Marci",
  "Mirana",
  "Muerta",
  "Oracle",
  "Snapfire",
  "Techies",
  "Void Spirit",
  "Windranger",
];

test(
  "a real pick screen shows who is free, picked and locked",
  pictures,
  async () => {
    const frame = await read("picking");
    assert.equal(frame.size, 31);
    const watch = new DraftWatch();
    assert.equal(watch.step(frame), undefined, "one frame is not enough");
    const seats = watch.step(frame);
    assert.deepEqual(seats.taken.sort(), ["Lina", "Spirit Breaker"]);
    assert.deepEqual(seats.locked.sort(), lockedThen);
    assert.equal(seats.open.length, 17);
  },
);

test(
  "portraits under a larger one are left out, never guessed",
  pictures,
  async () => {
    const truth = await read("picking");
    for (const name of ["hover", "chosen"]) {
      const frame = await read(name);
      assert(frame.size > 20 && frame.size < 31, name + " " + frame.size);
      for (const [hero, state] of frame) assert.equal(state, truth.get(hero));
    }
  },
);

test("other screens are not a draft", pictures, async () => {
  const frame = await scan("picking"),
    image = await pixels("picking");
  const without = (words) => readDraft({ ...frame, words }, image, heroes);
  assert.equal(without([]), undefined);
  assert.equal(without(frame.words.slice(0, 2)), undefined);
  assert.equal(
    without(frame.words.map((w, i) => ({ ...w, y: w.y + i * 40 }))),
    undefined,
  );
});

test("suggests only heroes that are free, unfinished ones first", () => {
  const seats = {
    open: ["Legion Commander", "Mars", "Axe", "Sniper"],
    taken: ["Lina", "Spirit Breaker"],
    locked: lockedThen,
  };
  const won = (name) => name === "Legion Commander";
  const picks = draftPicks(names, won, seats, ["Axe"]);
  for (const gone of [...seats.taken, ...seats.locked])
    assert(!picks.some((p) => p.name === gone), gone);
  assert(
    picks.some((p) => p.name === "Axe"),
    "unlocked since the last match",
  );
  assert.equal(picks[0].needed, true);
  assert(
    picks.findIndex((p) => p.name === "Legion Commander") >
      picks.findIndex((p) => p.name === "Sniper"),
  );
  const strongest = draftPicks(names, () => true, seats);
  assert.equal(strongest[0].name, "Legion Commander");
});

test("before the screen is read, last match's padlocks count", () => {
  const picks = draftPicks(names, () => false, undefined, ["Oracle"]);
  assert.equal(picks.length, 30);
  assert(!picks.some((p) => p.name === "Oracle"));
});

test("teammates change the estimate a little", () => {
  assert.equal(pairWith("Largo", "Muerta"), pairWith("Muerta", "Largo"));
  const rate = (taken) =>
    draftPicks(names, () => false, { open: [], taken, locked: [] }).find(
      (p) => p.name === "Largo",
    );
  const alone = rate([]),
    paired = rate(["Muerta"]);
  assert(paired.rate > alone.rate && paired.rate - alone.rate < 0.06);
  assert.equal(paired.mate?.name, "Muerta");
  assert.match(
    pickReason(paired, ["Muerta"], false),
    /^You still need this win\. .*does well next to Muerta\.$/,
  );
  assert.doesNotMatch(pickReason(alone, [], true), /need|teammates/);
});

test("padlocks are remembered until the hero is seen free", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  rememberLocked({ open: [], taken: [], locked: ["Kez", "Largo"] });
  rememberLocked({ open: ["Largo"], taken: ["Kez"], locked: ["Oracle"] });
  assert.deepEqual(lockedHeroes(), ["Kez", "Oracle"]);
  store.set("heroesLocked", "{broken");
  assert.deepEqual(lockedHeroes(), []);
  delete globalThis.localStorage;
});

test("the feed says when picking starts and what the player took", () => {
  const signal = (state, hero, name = "camp") =>
    decodeSignal(
      {
        enabled: true,
        last: 1000,
        session: 5,
        error: null,
        live: {
          map: { name, game_state: "DOTA_GAMERULES_STATE_" + state },
          hero,
        },
      },
      entries,
      2000,
    );
  assert.deepEqual(signal("HERO_SELECTION", { id: 0 }).draft, {});
  assert.equal(signal("HERO_SELECTION", { id: 0 }).active, false);
  assert.deepEqual(
    signal("STRATEGY_TIME", { id: 135, name: "npc_dota_hero_dawnbreaker" })
      .draft,
    { picked: "Dawnbreaker" },
  );
  assert.equal(signal("WAIT_FOR_PLAYERS_TO_LOAD", { id: 0 }).draft, undefined);
  assert.equal(signal("HERO_SELECTION", { id: 0 }, "dota").draft, undefined);
});
