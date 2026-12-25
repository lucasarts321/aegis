import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeSignal } from "../src/live.ts";

const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const now = 50000;
const live = {
  map: { name: "camp" },
  hero: { name: "npc_dota_hero_hoodwink", id: 123 },
};
const all = Array.from({ length: 6 }, (_, i) => "slot" + i);
const read = (frame = {}, changes = {}) =>
  decodeSignal(
    {
      enabled: true,
      last: now - 1,
      error: null,
      session: 45000,
      live: { ...live, ...frame },
      ...changes,
    },
    entries,
    now,
  );

test("camp selection and strategy frames wait for gameplay", () => {
  for (const state of [
    "WAIT_FOR_PLAYERS_TO_LOAD",
    "HERO_SELECTION",
    "STRATEGY_TIME",
  ]) {
    const result = read({
      map: { name: "camp", game_state: "DOTA_GAMERULES_STATE_" + state },
      hero: state === "WAIT_FOR_PLAYERS_TO_LOAD" ? { id: 0 } : live.hero,
      gold: 600,
      items: {},
    });
    assert.equal(result.midway, true);
    assert.equal(result.active, false);
    assert.equal(result.gold, undefined);
  }
});
test("observed Hoodwink session on camp reports boots and gold, not which souvenir was picked", () => {
  const frame = {
    map: { name: "camp", game_state: "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS" },
    hero: { id: 123, name: "npc_dota_hero_hoodwink" },
    gold: 50,
    items: {
      neutral0: { name: "item_dark_carnival_souvenir_activator" },
      slot0: { name: "item_boots" },
    },
    abilities: {
      ability0: { name: "hoodwink_acorn_shot" },
      ability1: { name: "hoodwink_bushwhack" },
      ability2: { name: "hoodwink_scurry" },
      ability3: { name: "hoodwink_sharpshooter" },
      ability4: { name: "seasonal_dark_carnival_balloon" },
    },
  };
  const result = read(frame);
  assert.equal(result.active, true);
  assert.equal(result.midway, true);
  assert.equal(result.hero, "Hoodwink");
  assert.equal(result.gold, 50);
  assert.equal(result.lives, undefined);
  assert.equal(result.souvenirs, undefined);
  assert.equal(result.gear, undefined);
  assert.deepEqual(result.partialGear, ["midway/item/boots"]);
  assert.deepEqual(result.unknown, []);
  assert.equal(read({ map: {}, items: frame.items }).midway, true);
  assert.equal(read({ map: {}, abilities: frame.abilities }).midway, true);
});
test("stale, future, paused, stopped, absent and post-game states stay inactive", () => {
  for (const overrides of [
    { last: now - 10000 },
    { last: now + 1 },
    { enabled: false },
    { error: "busy" },
    { live: null },
  ]) {
    const r = read({ gold: 0 }, overrides);
    assert.equal(r.active, false);
    assert.equal(r.gold, undefined);
  }
  assert.equal(read({}, { last: now - 9999 }).active, true);
  assert.equal(read({ map: { paused: true } }).active, false);
  assert.equal(
    read({ map: { game_state: "DOTA_GAMERULES_STATE_POST_GAME" } }).active,
    false,
  );
});
test("unknown game modes have no confirmation flag and known other modes are inactive", () => {
  assert.equal(read({ map: { name: "custom" } }).midway, undefined);
  assert.equal(
    read({ map: { name: "dota", customgamename: "unknown" } }).midway,
    undefined,
  );
  assert.equal(
    read({ map: { name: "dota", customgamename: "dark_carnival" } }).midway,
    true,
  );
  assert.equal(read({ map: { name: "dota" } }).midway, false);
  assert.equal(read({ map: { name: "dota" } }).active, false);
});
test("Midway hero aliases, numeric ID fallback and positive match IDs", () => {
  for (const name of [
    "npc_dota_hero_shredder",
    "npc_dota_hero_shredder_dc",
    "dc_shredder",
    "Timbersaw",
  ])
    assert.equal(read({ hero: { name } }).hero, "Timbersaw");
  assert.equal(read({ hero: { id: 135 } }).hero, "Dawnbreaker");
  assert.equal(
    read({ hero: { name: "npc_dota_hero_nevermore" } }).active,
    false,
  );
  assert.equal(read({ hero: {} }).active, false);
  for (const matchid of [0, "-1", null, "", "foo", false, 1.5, 1e20])
    assert.equal(read({ map: { matchid } }).match, undefined);
  assert.equal(
    read({ map: { matchid: "0001234567890123456789" } }).match,
    "1234567890123456789",
  );
});
test("a missing gold split or lives must never imply zero", () => {
  for (const value of [null, -1, "", false, "7.5", 1e15]) {
    const r = read({ gold: value, player: { lives: value } });
    assert.equal(r.gold, undefined);
    assert.equal(r.lives, undefined);
  }
  assert.equal(read({ player: { gold_reliable: 123 } }).gold, undefined);
  assert.equal(
    read({ player: { gold_reliable: "123", gold_unreliable: 2 } }).gold,
    125,
  );
  assert.equal(
    read({ gold: 0, player: { gold_reliable: 123, gold_unreliable: 9 } }).gold,
    0,
  );
  assert.equal(read({ player: { extra_lives: 0 } }).lives, 0);
});
test("empty, missing, partial and unknown inventory are distinct", () => {
  assert.equal(read().gear, undefined);
  assert.equal(read({ items: {} }).gear, undefined);
  assert.equal(
    read({ items: { slot1: { name: "item_dc_cloak" } } }).gear,
    undefined,
  );
  assert.equal(read({ items: { slot0: { name: "empty" } } }).gear, undefined);
  assert.deepEqual(read({ items: {}, emptyItemSlots: all }).gear, []);
  const partial = read({
    items: { slot0: { name: "item_dc_unseen" } },
    emptyItemSlots: all.slice(1),
  });
  assert.equal(partial.gear, undefined);
  assert.deepEqual(partial.unknown, ["item_dc_unseen"]);
  const pickup = read({
    items: { slot0: { name: "item_dark_carnival_life_pickup" } },
    emptyItemSlots: all.slice(1),
  });
  assert.equal(pickup.lives, undefined);
  assert.equal(pickup.gear, undefined);
});
test("inventory uses exact mode IDs, aliases, duplicate positions and backpack aliases", () => {
  const items = {
    slot1: { name: "item_dc_cloak" },
    slot0: { name: "item_cloak" },
    slot2: { name: "item_dc_boots_of_bearing" },
    slot3: { name: "item_boots_of_bearing" },
    slot4: { name: "empty" },
    slot5: { name: "empty" },
    slot6: { name: "item_dc_pipe" },
    backpack0: { name: "item_dc_pipe" },
    backpack1: { name: "empty" },
    backpack2: { name: "empty" },
    stash1: { name: "item_unknown" },
    teleport0: { name: "item_tpscroll" },
    neutral0: { name: "item_unknown" },
  };
  assert.deepEqual(
    read({ items }).gear,
    ["cloak", "cloak", "dc_boots_of_bearing", "boots_of_bearing", "pipe"].map(
      (k) => "midway/item/" + k,
    ),
  );
  assert.deepEqual(read({ items }).unknown, []);
  assert.equal(
    read({ items: { ...items, backpack0: { name: "item_force_staff" } } }).gear,
    undefined,
  );
  delete items.backpack2;
  assert.equal(read({ items }).gear, undefined);
});
test("relic aliases supply positive evidence and regular abilities never imply an augment", () => {
  const id = "midway/souvenir/dark_carnival_relic_adepts_talon";
  for (const name of [
    "item_dark_carnival_relic_adepts_talon",
    "item_dc_relic_adepts_talon",
  ]) {
    const result = read({
      items: { slot0: { name } },
      emptyItemSlots: all.slice(1),
    });
    assert.deepEqual(result.souvenirs, [id]);
  }
  assert.deepEqual(
    read({
      abilities: { ability1: { name: "dark_carnival_relic_adepts_talon" } },
    }).souvenirs,
    [id],
  );
  assert.equal(
    read({ abilities: { ability0: { name: "dawnbreaker_luminosity_dc" } } })
      .gear,
    undefined,
  );
  assert.equal(read({ items: {}, emptyItemSlots: all }).souvenirs, undefined);
});
