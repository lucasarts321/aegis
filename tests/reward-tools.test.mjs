import test from "node:test";
import assert from "node:assert/strict";
import { adviseEvent, events } from "../src/reward-tools.ts";

const socket = {
  host: "item:greater_crit",
  core: "Seed Repeater chance",
  total: 1,
  useful: 1,
  open: true,
  curse: "none",
  upgradable: true,
  charge: false,
};
const prices = {
  duplicate: 1600,
  universal_amplifier: 1000,
  item_extra_charge: 2000,
  fill: 1200,
  reroll: 1200,
};
function check(id, changes = {}, context = {}) {
  return adviseEvent(id, {
    danger: false,
    prices,
    gold: 2000,
    hostName: "Daedalus",
    socket: { ...socket, ...changes },
    ...context,
  });
}

test("every choice has a stable key and a useful response without live data", () => {
  assert.equal(new Set(events.map((e) => e.id)).size, events.length);
  for (const e of events) {
    assert.ok(e.name && e.description && e.window && e.offers.length);
    assert.equal(new Set(e.offers.map((o) => o.key)).size, e.offers.length);
    const result = adviseEvent(e.id, { danger: false, prices: {} });
    assert.ok(result.call && result.reason && Array.isArray(result.notes));
    assert.doesNotMatch(JSON.stringify(result), /undefined|NaN/);
  }
  assert.match(check("unknown").call, /Check/);
});

test("Ditto copies at random while the Duplicator tool can isolate a core on a mixed item", () => {
  const mixed = { total: 3, useful: 1 };
  assert.match(check("ditto", mixed).reason, /1 of 3.*random/);
  assert.match(
    check("duplicator", mixed).call,
    /Duplicate Seed Repeater chance/,
  );
  assert.match(check("ditto").reason, /Seed Repeater chance/);
  assert.match(check("ditto", { total: 3, useful: 3 }).reason, /random/);
  assert.match(check("ditto", { open: false }).reason, /free socket/);
  assert.match(check("duplicator", { open: false }).reason, /free socket/);
  assert.match(check("duplicator", { core: "" }).call, /Name the target/);
  for (const id of ["ditto", "duplicator"]) {
    assert.match(check(id, { curse: "unknown" }).call, /Inspect/);
    assert.match(check(id, { useful: 2 }).call, /Inspect/);
    assert.match(check(id, { host: "" }).call, /Inspect/);
  }
});

test("paid events require a current price, sufficient gold and survival covered", () => {
  for (const e of events.filter((e) => e.offers.some((o) => o.paid))) {
    assert.match(check(e.id, {}, { danger: true }).call, /survival/);
  }
  for (const duplicate of [null, undefined, -1, 0, 100.2, NaN, Infinity]) {
    assert.match(
      check("ditto", {}, { prices: { duplicate } }).reason,
      /displayed price/,
    );
  }
  assert.match(check("ditto", {}, { gold: undefined }).call, /Check your gold/);
  assert.match(check("ditto", {}, { gold: 1558 }).reason, /42 more/);
  assert.match(
    check("ditto", {}, { gold: 1600 }).call,
    /Duplicate on Daedalus/,
  );
  assert.match(
    check("ditto", {}, { prices: { duplicate: 2100 } }).reason,
    /100 more/,
  );
});

test("Doozy uses one socket, eligible actives and affordable prices when choosing between offers", () => {
  const active = { hostName: "Eul's Scepter" };
  const stacked = { total: 3, useful: 2, charge: true };
  assert.match(check("doozy", stacked, active).call, /Amplifier/);
  assert.match(check("doozy", { charge: true }, active).call, /Item Charge/);
  assert.match(
    check("doozy", { charge: true }, { ...active, gold: 1300 }).call,
    /Amplifier/,
  );
  assert.match(
    check("doozy", {}, { prices: { item_extra_charge: 50 } }).call,
    /Check/,
  );
  assert.match(check("doozy", { open: false }).reason, /free socket/);
  assert.match(
    check("doozy", { total: 0, useful: 0, core: "", charge: true }, active)
      .call,
    /Item Charge/,
  );
  assert.match(
    check("doozy", { total: 0, useful: 0, core: "" }).call,
    /Check another/,
  );
  assert.match(check("amplifier", stacked).call, /Amplify Daedalus/);
  assert.match(check("amplifier").call, /Compare/);
  assert.match(
    check("amplifier", { ...stacked, open: false }).reason,
    /free socket/,
  );
});

test("Pogo, Cleanser and Upgrader only act on compatible targets", () => {
  assert.match(check("pogo").call, /Upgrader/);
  assert.match(
    check("pogo", { curse: "attached" }).call,
    /2 Augment Cleansers/,
  );
  assert.match(
    check("cleanser", { curse: "attached" }).reason,
    /Keep the normal augment/,
  );
  assert.match(check("cleanser", { curse: "full" }).reason, /destroys/);
  for (const curse of ["unknown", "none"])
    assert.match(check("cleanser", { curse }).call, /Hold/);
  assert.match(check("pogo", { curse: "full" }).call, /later/);
  assert.match(check("pogo", { curse: "unknown" }).call, /later/);
  assert.match(
    check("cleanser", { curse: "full", useful: 0 }).call,
    /Do not cleanse/,
  );
  assert.match(check("ditto", { useful: 0 }).call, /counts/);
  assert.match(check("upgrader", { upgradable: false }).call, /Hold/);
  assert.match(
    check("upgrader", { open: false }).call,
    /Upgrade Seed Repeater chance/,
  );
});

test("a profitable roll still requires an Eldritch check before amplifying", () => {
  for (const curse of ["unknown", "full", "attached"]) {
    const stacked = { total: 3, useful: 2, curse };
    assert.match(check("amplifier", stacked).call, /Inspect/);
    assert.match(check("doozy", stacked).call, /Inspect/);
  }
});

test("a spare item and a valuable active item receive different advice", () => {
  const spare = { core: "", useful: 0, total: 3 };
  assert.match(check("smitty").call, /Protect Seed Repeater/);
  assert.match(check("smitty", spare).reason, /random/);
  assert.match(check("shifty").call, /Keep Daedalus/);
  assert.match(check("shifty", spare).reason, /two stages/);
  assert.match(
    check("shifty", { ...spare, open: false }).reason,
    /free socket/,
  );
  assert.match(check("recycleseus").reason, /destroys/);
  assert.match(check("extractor").reason, /keeps Daedalus/);
  assert.match(
    check("asmodeal", {}, { danger: true }).call,
    /Keep your life slot/,
  );
  assert.match(check("zappy", {}, { danger: true }).call, /Magic Resistance/);
  assert.match(check("zappy", { open: false }).call, /socket/);
  assert.match(check("bashy", {}, { danger: true }).call, /gold/);
});
