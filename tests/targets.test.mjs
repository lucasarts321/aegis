import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan } from "../src/shop.ts";
import { eid, specials } from "../src/context.ts";
import templates from "../scripts/puppet-labels.json" with { type: "json" };

const entries = JSON.parse(
  readFileSync(new URL("../reference/midway/catalog.json", import.meta.url)),
).map((e) => ({ ...e, collection: "midway" }));
const catalog = [...entries, ...specials(entries)];
const get = (name, kind = "item") => {
  const entry = catalog.find((e) => e.kind === kind && e.name === name);
  assert(entry, name);
  return entry;
};
const seed = get("Seed Repeater", "souvenir");
const offer = (name, effect, kind = "upgrade", cost = 487) => ({
  entry: get(name, kind),
  cost,
  effect,
});
const cleanser = offer("Augment Cleanser");
const duplicator = offer("Augment Duplicator");
const amplifier = offer("Augment Amplifier", "Affix bonus +25%");
const acorn = offer("Acorn Shot", "Bounce count +3", "ability");
const chance = "Seed Repeater · Acorn Shot chance +9%";
const legendary = "Seed Repeater · Acorn Shot chance +12%";
const bounces = "Acorn Shot · Bounce count +3";
const damage = "Acorn Shot · Bonus damage +120 / Base damage +15%";
const curse = "Eldritch · Health -30";
const boost = "Augment Amplifier · Augment power +25%";
const weak = "Bushwhack · Radius +65";
const loose = (effect, tier = "Rare", patch = {}) => ({
  slot: -1,
  index: -1,
  effect,
  tier,
  curse: "none",
  complete: true,
  ...patch,
});

// Each tuple is a socket in HUD order. Omitting its effect simulates an
// unread socket. Only a separate rim or verified red center identifies a curse.
function row(slot, name, ...sockets) {
  const colors = sockets.map(([color]) => color);
  const empty = colors.filter((c) => c === "empty").length;
  const redRims = sockets.flatMap(([, , penalty], index) =>
    penalty ? [index] : [],
  );
  const bindings = sockets.flatMap(([color, effect, penalty], index) =>
    effect
      ? [
          {
            index,
            effect: penalty ? effect + " / " + penalty : effect,
            curse: penalty ? "attached" : color === "red" ? "full" : "none",
            source: "Item tooltip",
          },
        ]
      : [],
  );
  return {
    slot,
    name,
    host: eid(get(name)),
    colors,
    redRims,
    empty,
    occupied: colors.length - empty,
    bindings,
    effects: bindings.map((b) => b.effect),
    seen: 1000,
    source: "Item tooltip",
    curse: redRims.length
      ? "attached"
      : colors.includes("red")
        ? "full"
        : bindings.length === colors.length - empty
          ? "none"
          : "unknown",
  };
}

function run(inventory, offers = [], patch = {}) {
  return plan({
    hero: "Hoodwink",
    catalog,
    round: "shop",
    gold: 2500,
    lives: 2,
    inventory,
    offers,
    owned: [seed, ...inventory.map((r) => get(r.name))],
    positions: Object.fromEntries(inventory.map((r) => [r.slot, r.host])),
    context: {
      fullSockets: inventory.filter((r) => !r.empty).map((r) => r.host),
    },
    ...patch,
  });
}
const action = (p, name) => {
  const matches = p.targets.filter((t) => t.action === name);
  assert.equal(matches.length, 1, name);
  return matches[0];
};
const strong = row(
  1,
  "Butterfly",
  ["purple", chance],
  ["purple", bounces],
  ["empty"],
);
const cursed = row(
  1,
  "Butterfly",
  ["blue"],
  ["purple", chance],
  ["yellow", legendary, "Agility -12"],
);
const full = row(
  2,
  "Daedalus",
  ["blue", "Bushwhack · Total damage +190"],
  ["red", curse],
  ["green", weak],
);

test("Cleanser chooses Butterfly's attached penalty over a weaker curse and a fully Eldritch roll", () => {
  const boots = row(
    4,
    "Power Treads",
    ["green"],
    ["purple", bounces],
    ["purple", chance, "Movement speed -12"],
  );
  const result = run([boots, full, cursed], [cleanser], { gold: 658 });
  const choice = action(result, "cleanse");
  assert.equal(choice.state, "ready");
  assert.equal(choice.available, true);
  assert.equal(choice.host, cursed.host);
  assert.equal(choice.index, 2);
  assert.match(choice.call, /Butterfly.*socket 3/i);
  assert.match(choice.reason, /Agility -12.*Seed Repeater.*12%/);
  assert.match(choice.alternative, /Power Treads.*Movement speed -12/);
  assert.equal(result.picks[0].entry.key, "tool_cleanser");
  assert.equal(result.remaining, 171);
  assert.match(result.picks[0].reasons.join(" "), /Butterfly.*socket 3/i);
  assert.equal(action(run([full], [cleanser]), "cleanse").state, "hold");
  assert.match(action(run([full]), "cleanse").reason, /destroy/i);
});

test("Rims, unread rolls and inconsistent tooltip values never authorize cleansing", () => {
  const unbound = row(
    1,
    "Butterfly",
    ["yellow", undefined, "Agility -12"],
    ["empty"],
  );
  for (const r of [
    unbound,
    { ...cursed, redRims: [] },
    row(1, "Butterfly", ["yellow", legendary, "Agility +12"]),
    row(1, "Butterfly", ["purple", legendary, "Agility -12"]),
    row(1, "Butterfly", [
      "yellow",
      "Seed Repeater · Acorn Shot chance +99%",
      "Agility -12",
    ]),
    row(1, "Butterfly", ["red"]),
    { ...cursed, bindings: [...cursed.bindings, cursed.bindings[1]] },
  ]) {
    const result = run([r], [cleanser]);
    assert.notEqual(action(result, "cleanse").state, "ready");
    assert.equal(result.ranked[0].score, 0);
    assert.equal(result.picks.length, 0);
  }
  const tax = row(1, "Butterfly", ["purple", bounces, "Shop item cost +5%"]);
  assert.equal(action(run([tax]), "cleanse").state, "ready");
});

test("Each tool chooses its own target and distinguishes the Duplicator from Ditto", () => {
  const copy = row(0, "Dragon Lance", ["yellow", legendary], ["empty"]);
  const stack = row(
    4,
    "Power Treads",
    ["purple", chance],
    ["purple", bounces],
    ["empty"],
  );
  const result = run([cursed, copy, stack], [cleanser, duplicator, amplifier]);
  assert.equal(action(result, "cleanse").host, cursed.host);
  const duplicate = action(result, "duplicate");
  assert.equal(duplicate.state, "ready");
  assert.equal(duplicate.host, copy.host);
  assert.equal(duplicate.index, 0);
  assert.equal(duplicate.effect, legendary);
  assert.match(duplicate.detail, /Ditto.*random/i);
  const amp = action(result, "amplify");
  assert.equal(amp.state, "ready");
  assert.equal(amp.host, stack.host);
  assert.equal(amp.index, 2);
  assert.equal(amp.useful, 2);
  assert.match(amp.reason, /\+25%/);
  assert.ok(result.ranked.every((r) => r.score > 0));
  assert.ok(result.ranked.every((r) => !r.pinnable));
});

test("Unverified copy destinations and cursed rolls do not justify a paid duplication", () => {
  const open = row(0, "Dragon Lance", ["green"], ["empty"]);
  const onlyCurse = row(
    1,
    "Butterfly",
    ["yellow", legendary, "Agility -12"],
    ["empty"],
  );
  for (const [gear, state] of [
    [[onlyCurse], "hold"],
    [[cursed], "hold"],
    [[cursed, open], "check"],
  ]) {
    const result = run(gear, [duplicator]);
    assert.equal(action(result, "duplicate").state, state);
    assert.equal(result.ranked[0].score, 0);
    assert.deepEqual(result.picks, []);
  }
  const blocked = run([strong], [duplicator, amplifier], {
    context: { fullSockets: [strong.host] },
  });
  assert.equal(
    blocked.ranked.every((r) => r.score === 0),
    true,
  );
});

test("Amplifier checks the actual signed value, all other rolls, and stacking uncertainty", () => {
  for (const pct of [15, 25, 35]) {
    const result = run(
      [strong],
      [offer("Augment Amplifier", "Augment power +" + pct + "%")],
    );
    assert.equal(action(result, "amplify").state, "ready");
    assert.equal(result.picks[0].entry.key, "support_all");
  }
  for (const effect of [
    undefined,
    "Affix bonus 25%",
    "Affix bonus +50%",
    "Affix bonus +25% / Damage -8",
  ]) {
    const result = run([strong], [offer("Augment Amplifier", effect)]);
    assert.notEqual(action(result, "amplify").state, "ready");
    assert.equal(result.ranked[0].score, 0);
  }
  for (const third of [
    ["purple", boost],
    ["red", curse],
    ["blue"],
    ["yellow", legendary, "Agility -12"],
  ]) {
    const risky = row(
      3,
      "Mage Slayer",
      ["purple", bounces],
      ["purple", chance],
      third,
      ["empty"],
    );
    const result = run([risky], [amplifier]);
    assert.equal(action(result, "amplify").state, "check");
    assert.equal(result.ranked[0].score, 0);
    assert.equal(
      action(run([risky, strong], [amplifier]), "amplify").host,
      strong.host,
    );
  }
});

test("A loose Amplifier can guide placement without endorsing a separate paid offer", () => {
  const incoming = loose(boost);
  const free = run([strong], [], { incoming });
  const amp = action(free, "amplify");
  assert.equal(amp.pending, true);
  assert.equal(amp.available, false);
  assert.equal(amp.state, "ready");
  assert.match(amp.reason, /25%/);
  assert.deepEqual(free.picks, []);
  const paid = run([strong], [offer("Augment Amplifier", "Affix bonus +35%")], {
    incoming,
  });
  assert.equal(paid.ranked[0].score, 0);
  assert.equal(paid.picks.length, 0);
  assert.notEqual(
    action(
      run([strong], [], {
        incoming: loose(boost, "Rare", { curse: "attached" }),
      }),
      "amplify",
    ).state,
    "ready",
  );
});

test("A full item can trade a penalty-only socket for a verified loose shop roll", () => {
  const result = run([full], [acorn, cleanser]);
  const choice = action(result, "replace");
  assert.equal(choice.state, "ready");
  assert.equal(choice.index, 1);
  assert.equal(choice.host, full.host);
  assert.equal(choice.offerId, eid(acorn.entry));
  const costly = offer(
    "Seed Repeater augment",
    "Acorn Shot chance +12%",
    "upgrade",
    2501,
  );
  const limited = run([full], [costly, acorn]);
  assert.equal(action(limited, "replace").offerId, eid(acorn.entry));
  assert.equal(limited.picks[0].entry.key, acorn.entry.key);
  assert.match(limited.picks[0].reasons[0], /Replace .*socket 2/);
  assert.ok(choice.effect.includes(curse) && choice.effect.includes(bounces));
  assert.match(choice.reason, /destroy.*extractor/i);
  assert.deepEqual(
    result.picks.map((o) => o.entry.name),
    ["Acorn Shot"],
  );
  const attached = offer("Mage Slayer", bounces, "item");
  const unknown = offer("Acorn Shot", "Bounce count +30", "ability");
  for (const o of [attached, unknown, offer("Bushwhack", bounces, "ability")]) {
    assert.notEqual(action(run([full], [o]), "replace").state, "ready");
  }
});

test("Replacement waits for complete coverage and protects core, valuable and unknown rolls", () => {
  const incoming = loose(legendary, "Legendary");
  const easy = row(0, "Dragon Lance", ["green", weak], ["purple", bounces]);
  const replace = action(run([easy], [], { incoming }), "replace");
  assert.equal(replace.state, "ready");
  assert.equal(replace.index, 0);
  assert.equal(replace.pending, true);
  assert.equal(replace.available, false);
  const spare = action(run([easy, strong], [], { incoming }), "replace");
  assert.equal(spare.state, "hold");
  assert.equal(spare.host, strong.host);
  assert.equal(spare.index, 2);
  const missing = run([easy], [], {
    incoming,
    owned: [seed, get(easy.name), get("Butterfly")],
  });
  assert.equal(action(missing, "replace").state, "check");
  const protectedItem = row(
    0,
    "Dragon Lance",
    ["green", "Acorn Shot · Bounce count +1"],
    ["purple", "Bushwhack · Radius +135"],
  );
  for (const r of [protectedItem, row(0, "Dragon Lance", ["red"], ["blue"])]) {
    assert.notEqual(
      action(run([r], [], { incoming }), "replace").state,
      "ready",
    );
  }
});

test("An incomplete, mismatched, cursed or foreign incoming roll cannot justify destroying a socket", () => {
  for (const incoming of [
    loose(bounces, "Rare", { complete: false }),
    loose(bounces, "Legendary"),
    loose(bounces, "Unknown"),
    loose(bounces, "Rare", { curse: "attached" }),
    loose("Counter Helix · Damage +130", "Legendary"),
    loose("Acorn Shot · Bonus damage +120"),
  ]) {
    const result = run([full], [], { incoming });
    assert.notEqual(
      action(result, "replace").state,
      "ready",
      JSON.stringify(incoming),
    );
    assert.deepEqual(result.picks, []);
  }
});

test("Selling, moving to backpack, changing slot or ambiguous equipment drops stale targets", () => {
  const held = get(cursed.name);
  for (const patch of [
    { owned: [seed] },
    { positions: { 6: cursed.host } },
    { positions: { 3: cursed.host } },
    {
      positions: { 1: cursed.host, 5: cursed.host },
      owned: [seed, held, held],
    },
    { inventory: [cursed, cursed] },
    { inventory: [{ ...cursed, occupied: 0 }] },
    { inventory: [{ ...cursed, slot: 6 }], positions: { 6: cursed.host } },
    { inventory: [{ ...cursed, name: "Dragon Lance" }] },
    { inventory: [] },
  ]) {
    const result = run([cursed], [cleanser], patch);
    assert.deepEqual(result.targets, []);
    assert.equal(result.ranked[0].score, 0);
  }
  const moved = run([{ ...cursed, slot: 3 }], [cleanser]);
  assert.equal(action(moved, "cleanse").slot, 3);
});

test("Target readiness never overrides balance, price, or the current board", () => {
  for (const [o, patch] of [
    [cleanser, { gold: 486 }],
    [cleanser, { goldKnown: false }],
    [{ ...cleanser, cost: null }, {}],
  ]) {
    const result = run([cursed], [o], patch);
    assert.equal(result.ranked[0].score, 0);
    assert.deepEqual(result.picks, []);
  }
  const souvenir = run([cursed], [cleanser], { round: "souvenir" });
  assert.ok(souvenir.targets.every((t) => !t.available));
  assert.deepEqual(souvenir.picks, []);
});

test("The task and the next fight break ties between equally rare rolls", () => {
  const acorns = row(
    4,
    "Power Treads",
    ["purple", bounces],
    ["purple", damage],
    ["empty"],
  );
  const wave = run([acorns], [], { context: { stage: "wave", need: "wave" } });
  const boss = run([acorns], [], { context: { stage: "final", need: "boss" } });
  assert.equal(action(wave, "duplicate").effect, bounces);
  assert.equal(action(boss, "duplicate").effect, damage);
  const axe = row(
    4,
    "Power Treads",
    ["purple", "Counter Helix · Damage +100"],
    ["purple", "Counter Helix · Attack damage reduction +7"],
    ["empty"],
  );
  const tank = run([axe], [], {
    hero: "Axe",
    owned: [get(axe.name)],
    lives: 0,
    context: { role: "tank" },
  });
  assert.equal(action(tank, "duplicate").index, 1);
  const ursa = row(
    0,
    "Dragon Lance",
    ["yellow", "Fury Swipes · Damage per attack +14"],
    ["empty"],
  );
  const dps = run([ursa], [], {
    hero: "Ursa",
    owned: [get(ursa.name)],
    context: { role: "boss" },
  });
  assert.equal(action(dps, "duplicate").state, "ready");
  assert.equal(action(dps, "duplicate").index, 0);
});

test("Every hero accepts an actual legendary ability roll and rejects the next hero's roll", () => {
  const heroes = entries.filter((e) => e.kind === "hero");
  assert.equal(heroes.length, 31);
  const effects = heroes.map((hero) => {
    const abilities = entries.filter(
      (e) => e.kind === "ability" && e.hero === hero.name,
    );
    const key = Object.keys(templates.levels).find(
      (k) =>
        k.startsWith(hero.key + "_") &&
        templates.levels[k][3] &&
        abilities.some((a) => a.name === templates.labels[k]?.split(" · ")[0]),
    );
    assert.ok(key, hero.name);
    return (
      templates.labels[key].split(" · ")[0] + " · " + templates.levels[key][3]
    );
  });
  for (const [i, hero] of heroes.entries()) {
    const enemy = effects[(i + 1) % heroes.length];
    const gear = row(
      4,
      "Power Treads",
      ["yellow", enemy],
      ["yellow", effects[i]],
      ["empty"],
    );
    const result = run([gear], [duplicator], {
      hero: hero.name,
      owned: [get(gear.name)],
    });
    const target = action(result, "duplicate");
    assert.equal(target.state, "ready", hero.name);
    assert.equal(target.index, 1, hero.name);
    assert.equal(target.effect, effects[i], hero.name);
    assert.equal(target.alternative, undefined, hero.name);
  }
});

test("The same name on a hero ability and a souvenir cannot substitute for possession", () => {
  for (const [hero, owner, name, text] of [
    [
      "Snapfire",
      "Mars",
      "Boomstick",
      "Explosion damage (of spear damage) +100%",
    ],
    ["Hoodwink", "Hoodwink", "Side Gunner", "Side gunners +1"],
  ]) {
    const gear = row(
      0,
      "Dragon Lance",
      ["yellow", name + " · " + text],
      ["empty"],
    );
    const item = get(gear.name);
    const wrong = run([gear], [duplicator], { hero, owned: [item] });
    assert.equal(action(wrong, "duplicate").state, "hold", hero);
    assert.equal(wrong.ranked[0].score, 0, hero);
    const right = run([gear], [duplicator], {
      hero: owner,
      owned: [item, get(name, "souvenir")],
    });
    assert.equal(action(right, "duplicate").state, "ready", owner);
    if (name === "Side Gunner") {
      // The title AND the entire signed effect match Gyrocopter's ability.
      const innate = run([gear], [duplicator], {
        hero: "Gyrocopter",
        owned: [item],
      });
      assert.equal(action(innate, "duplicate").state, "ready");
    }
  }
});

test("The matching Puppet King opener supplies bounded evidence only with sufficient wins", () => {
  const stat = {
    key: "relic_seed_repeater_chance",
    label: "Seed Repeater · Acorn Shot chance",
    kind: "souvenir",
    wins: 14,
    stacked: 4,
    copies: 20,
    losses: 60,
    late: 5,
    hosts: [],
  };
  const group = {
    hero: "Hoodwink",
    opener: "Seed Repeater",
    wins: 20,
    losses: 100,
    late: 10,
    rolls: [stat],
  };
  const book = (patch = {}) => ({
    meta: { id: "example" },
    cohorts: [{ ...group, ...patch }],
  });
  const active = row(0, "Dragon Lance", ["purple", chance], ["empty"]);
  const details = (patch) =>
    action(run([active], [duplicator], { book: book(), ...patch }), "duplicate")
      .detail;
  assert.match(details({}), /14 of 20 winning builds.*4 stacked/);
  for (const patch of [
    { context: { difficulty: 4 } },
    { context: { community: false } },
    { book: book({ opener: "Conifer Caltrops" }) },
    { book: book({ wins: 9, rolls: [{ ...stat, wins: 6 }] }) },
    { book: book({ rolls: [{ ...stat, stacked: 15 }] }) },
  ])
    assert.doesNotMatch(details(patch), /winning builds/);
});

test("A pending bonus with the wrong tier stays under review", () => {
  for (const tier of ["Legendary", "Unknown", "Uncommon"]) {
    const pending = action(
      run([strong], [], { incoming: loose(boost, tier) }),
      "amplify",
    );
    assert.notEqual(pending.state, "ready", tier);
  }
});

test("A cursed or unverified incoming roll does not get an open socket recommendation", () => {
  for (const incoming of [
    loose(bounces + " / Agility -12", "Rare", { curse: "attached" }),
    loose(curse, "Eldritch", { curse: "full" }),
    loose("Acorn Shot · Bounce count +30"),
    loose("Acorn Shot · Bonus damage +120"),
    loose("Counter Helix · Damage +130", "Legendary"),
  ]) {
    const choice = action(run([strong], [], { incoming }), "replace");
    assert.notEqual(choice.state, "ready");
    assert.doesNotMatch(
      [choice.call, choice.reason].join(" "),
      /try .*socket|use .*socket|place .*socket/i,
    );
    assert.equal(choice.index, undefined);
  }
});

test("The last free socket cannot be spent twice in one shop", () => {
  for (const offers of [
    [duplicator, amplifier],
    [amplifier, acorn],
    [acorn, duplicator],
    [acorn, amplifier, duplicator],
  ]) {
    const result = run([strong], offers);
    assert.equal(
      result.picks.length,
      1,
      offers.map((o) => o.entry.name).join(" + "),
    );
    assert.equal(result.remaining, 2500 - result.picks[0].cost);
  }
});
test("Placement clusters matching rolls while leaving a distinct socket for a boost", () => {
  const paired = row(0, "Butterfly", ["purple", chance], ["empty"], ["empty"]);
  const vacant = row(1, "Daedalus", ["empty"], ["empty"], ["empty"]);
  for (const inventory of [
    [paired, vacant],
    [vacant, paired],
  ]) {
    const p = run(inventory, [], { incoming: loose(bounces) }).placement;
    assert.equal(p.source, "revealed");
    assert.equal(p.state, "ready");
    assert.equal(p.choices[0].name, "Butterfly");
    assert.equal(p.choices[0].index, 1);
    assert.equal(p.reserve.tool, "Amplifier");
    assert.equal(p.reserve.host, paired.host);
    assert.equal(p.reserve.index, 2);
    assert.equal(p.choices[1].name, "Daedalus");
  }
});

test("Saving an Amplifier socket can outweigh the incidental value of a spare roll", () => {
  const other = row(0, "Wraith Band", ["empty"]);
  const pending = loose(weak, "Common");
  const ready = run([strong, other], [], { incoming: pending }).placement;
  assert.equal(ready.choices[0].host, other.host);
  assert.equal(ready.reserve.host, strong.host);
  assert.equal(ready.reserve.index, 2);
  assert.equal(ready.reserve.tool, "Amplifier");
  const last = run([strong, other], [], {
    incoming: pending,
    context: { stage: "final" },
  }).placement;
  assert.equal(last.reserve, undefined);
  assert.equal(last.choices[0].host, strong.host);
});

test("Book a Duplicator only if a second socket will remain open", () => {
  const item = row(0, "Power Treads", ["green"], ["empty"], ["empty"]);
  const p = run([item], [], { incoming: loose(bounces) }).placement;
  assert.deepEqual(
    [p.choices[0].index, p.reserve.index, p.reserve.tool],
    [1, 2, "Duplicator"],
  );
  const after = row(
    0,
    "Power Treads",
    ["green"],
    ["purple", bounces],
    ["empty"],
  );
  const idle = run([after]).placement;
  assert.equal(idle.source, "plan");
  assert.equal(idle.reserve.index, 2);
  const used = run([after], [], { incoming: loose(chance) }).placement;
  assert.equal(used.reserve, undefined);
  assert.equal(used.choices[0].index, 2);
  assert.equal(
    run([after], [], { context: { stage: "final" } }).placement,
    undefined,
  );
});

test("Attached penalties produce a conditional destination, never an instruction to commit", () => {
  const incoming = loose(chance + " / Movement speed -12", "Rare", {
    curse: "attached",
  });
  const p = run([strong], [], { incoming }).placement;
  assert.equal(p.state, "check");
  assert.match(p.warning, /Movement speed -12/);
  assert.equal(p.choices[0].index, 2);
  assert.equal(p.reserve, undefined);
  for (const item of [
    loose(chance, "Unknown"),
    loose(chance, "Rare", { complete: false }),
    loose("Seed Repeater · Acorn Shot chance +42%"),
    loose(curse, "Eldritch", { curse: "full" }),
  ]) {
    assert.notEqual(
      run([strong], [], { incoming: item }).placement?.state,
      "ready",
    );
  }
});

test("A known installed Amplifier attracts clean rolls and no second boost is assumed", () => {
  const boosted = row(
    3,
    "Wraith Band",
    ["purple", boost],
    ["empty"],
    ["empty"],
  );
  const other = row(2, "Daedalus", ["empty"], ["empty"], ["empty"]);
  const p = run([other, boosted], [], { incoming: loose(chance) }).placement;
  assert.equal(p.choices[0].name, boosted.name);
  assert.match(p.reason, /25%/);
  assert.notEqual(p.reserve?.tool, "Amplifier");
  const partial = row(
    2,
    "Mage Slayer",
    ["blue"],
    ["purple", bounces],
    ["empty"],
  );
  assert.equal(
    run([partial], [], { incoming: loose(boost) }).placement.state,
    "check",
  );
  assert.equal(
    run([strong, partial], [], { incoming: loose(boost) }).placement.state,
    "ready",
  );
});

test("Pending rolls require active, unambiguous positions and cannot override full sockets", () => {
  const incoming = loose(bounces);
  for (const patch of [
    { positions: { 6: strong.host } },
    { positions: { 2: strong.host } },
    { context: { fullSockets: [strong.host] } },
    { inventory: [] },
    { inventory: [strong, strong] },
    { inventory: [{ ...strong, redRims: [2] }] },
  ]) {
    assert.equal(
      run([strong], [], { incoming, ...patch }).placement,
      undefined,
    );
  }
  const other = row(0, "Power Treads", ["green"], ["empty"]);
  const p = run([strong, other], [], {
    inventory: [strong],
    incoming,
  }).placement;
  assert.equal(p.state, "check");
  assert.equal(p.reserve, undefined);
  const result = run([full], [], { incoming });
  assert.equal(result.placement, undefined);
  assert.match(action(result, "replace").reason, /destroy/);
});

test("Shop previews follow a priced loose purchase and disappear when unaffordable or gear-bound", () => {
  const open = row(1, "Butterfly", ["empty"], ["empty"]);
  const p = run([open], [acorn]).placement;
  assert.equal(p.source, "shop");
  assert.equal(p.effect, bounces);
  assert.equal(p.choices[0].host, open.host);
  for (const o of [
    { ...acorn, cost: null },
    { ...acorn, cost: 2501 },
    offer("Mage Slayer", bounces, "item"),
  ]) {
    assert.equal(run([open], [o]).placement, undefined);
  }
});
test("Amplifier ranks complete clean gear first, and describes a verified downside on a conditional host", () => {
  const known = row(
    3,
    "Mage Slayer",
    ["purple", chance],
    ["purple", damage],
    ["red", "Eldritch · Spell amplification -2%"],
    ["purple", bounces],
    ["empty"],
  );
  const partial = row(
    0,
    "Dragon Lance",
    ["purple", chance],
    ["blue"],
    ["empty"],
  );
  const result = run([known, partial], [], { incoming: loose(boost) });
  const check = action(result, "amplify");
  assert.equal(check.state, "check");
  assert.equal(check.host, known.host);
  assert.match(check.reason, /Spell amplification -2%/);
  assert.equal(result.placement.choices[0].index, 4);
  assert.equal(result.placement.state, "check");
  const ready = action(run([known, partial, strong], [amplifier]), "amplify");
  assert.equal(ready.state, "ready");
  assert.equal(ready.host, strong.host);
  const unknown = {
    ...known,
    bindings: known.bindings.filter((b) => b.curse !== "full"),
  };
  assert.equal(
    action(run([unknown, partial], [amplifier]), "amplify").host,
    partial.host,
  );
});
test("An item-level pair can inform an Amplifier without authorizing a targeted copy", () => {
  const pair = row(0, "Power Treads", ["purple"], ["purple"], ["empty"]);
  pair.memory = {
    events: [],
    lineage: [],
    unassigned: [chance, damage].map((effect) => ({
      indices: [0, 1],
      effect,
      curse: "none",
      source: "Recipe",
    })),
  };
  const result = run([pair], [amplifier, duplicator]);
  const target = action(result, "amplify");
  assert.equal(target.useful, 2);
  assert.equal(target.state, "ready");
  assert.notEqual(action(result, "duplicate").state, "ready");
  assert.equal(action(result, "duplicate").index, undefined);
});
