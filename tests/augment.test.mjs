import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyze } from "../src/augment.ts";
import { eid, specials } from "../src/context.ts";
import { plan } from "../src/shop.ts";

const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
catalog.push(...specials(catalog));
const get = (name) => catalog.find((x) => x.name === name);
const seed = get("Seed Repeater"),
  boots = get("Power Treads");
const roll = (key, label, patch = {}) => ({
  key,
  label,
  kind: "ability",
  wins: 14,
  stacked: 5,
  copies: 20,
  losses: 7,
  late: 2,
  hosts: [["Power Treads", 8]],
  ...patch,
});
const bounce = roll(
  "hoodwink_acorn_shot_bounce_count",
  "Acorn Shot · Bounce count",
);
const damage = roll(
  "hoodwink_acorn_shot_base_damage_pct",
  "Acorn Shot · Bonus and base damage",
);
const cooldown = roll(
  "hoodwink_acorn_shot_AbilityCooldown_AbilityManaCost",
  "Acorn Shot · Cooldown / Mana cost",
);
const chance = roll(
  "relic_seed_repeater_chance",
  "Seed Repeater · Acorn Shot chance",
  { kind: "souvenir", wins: 16, stacked: 8, copies: 32 },
);
const utility = roll("item_stat_bonus", "Item Base Stats", { kind: "utility" });
const cohort = {
  hero: "Hoodwink",
  opener: "Seed Repeater",
  wins: 20,
  losses: 100,
  late: 10,
  rolls: [damage, cooldown, bounce, chance, utility],
};
const book = (group = cohort) => ({
  meta: { id: "fixture" },
  cohorts: [group],
});
const offer = (name, effect, patch = {}) => ({
  entry: get(name),
  effect,
  cost: 1000,
  ...patch,
});
const acorn = offer("Acorn Shot", "Bounce count +3");
const ring = offer(
  "Ring of Health",
  "Acorn Shot · Bonus damage +90 / Base damage +10%",
);
const settings = {
  hero: "Hoodwink",
  book: book(),
  gold: 1800,
  lives: 2,
  owned: [seed, boots],
  offers: [acorn],
  round: "shop",
  catalog,
  context: { stage: "wave" },
};
const state = {
  active: [boots],
  held: [seed],
  opener: seed,
  known: true,
  task: "damage",
};
function inspect(o = acorn, patch = {}, s = {}) {
  const row = { score: 65, reasons: ["Original advice."], ...o };
  const intel = analyze(
    { ...settings, offers: [o], ...patch },
    { ...state, ...s },
    [row],
  );
  return { row, intel, match: row.intel };
}
test("Signed rolls resolve exact effect families on abilities, components, the opener and Item Base Stats", () => {
  for (const [o, r] of [
    [acorn, bounce],
    [ring, damage],
    [offer("Acorn Shot", "Base damage +10% / +90 bonus damage"), damage],
    [
      offer("Void Stone", "Acorn Shot · Cooldown −12% / Mana cost -6%"),
      cooldown,
    ],
    [offer("Seed Repeater augment", "Acorn shot chance +12%"), chance],
    [offer("Item Base Stats", "Stat and passive bonuses +50%"), utility],
  ]) {
    const { intel, row, match } = inspect(o);
    assert.equal(match?.key, r.key, o.effect);
    assert.equal(intel.offers[0], match);
    assert.ok(match.bonus > 0 && match.bonus <= 8);
    assert.equal(row.score, 65 + match.bonus);
    assert.match(match.reason, new RegExp(r.wins + "/20"));
    assert.equal(row.reasons[0], "Original advice.");
  }
});
test("Incomplete or ambiguous reads, mismatched abilities, penalties and guesses cannot earn credit", () => {
  for (const o of [
    offer("Acorn Shot", "Bonus damage +60 / Base damage"),
    offer("Acorn Shot", "Bonus damage +60"),
    offer("Acorn Shot", "Bounce count +0"),
    offer("Acorn Shot", "Bounce count 3"),
    offer("Acorn Shot", "Bounce count -3"),
    offer("Acorn Shot", "Bounce count -+3"),
    offer("Acorn Shot", "Bounce count +3 / Unknown -2"),
    offer("Acorn Shot", "Bounce count +3 / Bounce count -1"),
    offer("Acorn Shot", "Cooldown -12% / Mana cost +6%"),
    offer("Acorn Shot", "Cooldown / Mana cost"),
    offer("Acorn Shot", "Scurry · Bounce count +1"),
    offer("Bushwhack", "Bounce count +1"),
    offer("Ring of Health", "Bounce count +3"),
    offer("Seed Repeater augment", "Acorn shot chance"),
    offer("Black King Bar", ring.effect),
    offer("Extra life", ring.effect),
    offer("Rare souvenir augment", "Acorn shot chance +12%"),
    offer("Boots of Speed", "Health -30"),
  ]) {
    const { match, row } = inspect(o);
    assert.equal(match, undefined, o.effect);
    assert.equal(row.score, 65);
  }
  const ambiguous = book({
    ...cohort,
    rolls: [
      bounce,
      { ...bounce, key: "different", wins: 1, stacked: 0, copies: 1 },
    ],
  });
  assert.equal(inspect(acorn, { book: ambiguous }).match, undefined);
});
test("A readable primary roll with a signed drawback retains its caution and receives less credit", () => {
  const normal = inspect(ring);
  const withPenalty = inspect({
    ...ring,
    effect: ring.effect + " / Attack speed −10",
  });
  assert.equal(withPenalty.match.key, damage.key);
  assert.ok(withPenalty.match.bonus < normal.match.bonus);
  assert.match(withPenalty.match.reason, /penalty/);
});
test("Match hero, confirmed opener and Puppet King. Never infer an unknown choice from a roster", () => {
  for (const patch of [
    { hero: "Axe" },
    { context: { community: false } },
    { context: { difficulty: 4 } },
    { book: undefined },
    { book: book({ ...cohort, opener: "Conifer Caltrops" }) },
  ])
    assert.equal(inspect(acorn, patch).intel, undefined);
  assert.equal(inspect(acorn, {}, { opener: undefined }).intel, undefined);
  for (const { match } of [
    inspect(acorn, { goldKnown: false }),
    inspect({ ...acorn, cost: null }),
    inspect(acorn, { round: "souvenir" }),
  ])
    assert.equal(match, undefined);
});
test("Use distinct builds and stacked builds only. Repeated sockets and losses cannot inflate ranking", () => {
  const baseline = inspect();
  const repeated = inspect(acorn, {
    book: book({
      ...cohort,
      late: 1000,
      losses: 5000,
      rolls: [{ ...bounce, late: 1000, losses: 5000, copies: 999 }, bounce],
    }),
  });
  assert.equal(repeated.intel.rolls.length, 1);
  assert.equal(repeated.row.score, baseline.row.score);
  assert.equal(repeated.intel.rolls[0].late, 1000);
  const active = inspect(acorn, {
    augments: [
      "Acorn Shot · Bounce count +1",
      "Acorn Shot · Cooldown -12% / Mana cost -6%",
    ],
  });
  assert.equal(active.match.observed, 1);
  assert.ok(active.match.bonus < baseline.match.bonus);
  const noStack = inspect(acorn, {
    augments: ["Acorn Shot · Bounce count +2"],
    book: book({ ...cohort, rolls: [{ ...bounce, stacked: 0 }] }),
  });
  assert.equal(noStack.match.bonus, 0);
});
test("Low samples stay descriptive and signed credit cannot exceed the cap", () => {
  for (const [wins, hits] of [
    [9, 9],
    [10, 2],
    [500, 2],
  ]) {
    const { match } = inspect(acorn, {
      book: book({
        ...cohort,
        wins,
        rolls: [{ ...bounce, wins: hits, stacked: 0 }],
      }),
    });
    assert.equal(match.bonus, 0);
    assert.match(match.reason, /Small sample/);
  }
  const threshold = inspect(acorn, {
    book: book({
      ...cohort,
      wins: 10,
      rolls: [{ ...bounce, wins: 3, stacked: 0 }],
    }),
  });
  assert.ok(threshold.match.bonus > 0);
  for (const [before, after] of [
    [25, 25],
    [95, 96],
    [98, 98],
    [100, 100],
  ])
    assert.equal(inspect({ ...acorn, score: before }).row.score, after);
});
test("Hosts only refer to usable equipment, and hard combat and slot constraints still apply", () => {
  assert.match(inspect().match.reason, /Power Treads/);
  const blocked = inspect(acorn, { context: { fullSockets: [eid(boots)] } });
  assert.doesNotMatch(blocked.match.reason, /Power Treads/);
  for (const result of [
    blocked,
    inspect(acorn, { lives: 0 }),
    inspect(acorn, {}, { tank: true }),
    inspect(acorn, {}, { task: "tank" }),
    inspect(acorn, {}, { near: true }),
    inspect(ring, {}, { active: Array(6).fill(boots) }),
  ])
    assert.equal(result.match.bonus, 0);
  const hostless = inspect(acorn, {}, { active: [get("Butterfly")] });
  assert.doesNotMatch(hostless.match.reason, /Power Treads/);
});
test("Keep unavailable souvenirs, legacy, negative-only sockets and event choices off the shopping list", () => {
  const group = {
    ...cohort,
    rolls: [
      bounce,
      chance,
      utility,
      roll("eldritch_max_health", "Eldritch · Max health"),
      roll("event_npc_glass_cannon", "Glass Cannon"),
      roll("old", "Old (legacy)"),
      roll(
        "relic_conifer_caltrops_distance",
        "Conifer Caltrops · Tree distance",
        { kind: "souvenir" },
      ),
    ],
  };
  const result = inspect(acorn, { book: book(group) });
  assert.deepEqual(
    result.intel.rolls.map((r) => r.key),
    [chance.key, bounce.key, utility.key],
  );
  assert.equal(result.intel.archive, "fixture");
});
test("Every Midway hero can match a signed ability roll without relying on a hero whitelist", () => {
  const heroes = catalog.filter(
    (e) => e.collection === "midway" && e.kind === "hero",
  );
  assert.equal(heroes.length, 31);
  for (const { name: hero } of heroes) {
    const opener = catalog.find(
      (e) =>
        e.kind === "souvenir" && (e.hero === hero || e.pool?.includes(hero)),
    );
    const ability = catalog.find(
      (e) => e.kind === "ability" && e.hero === hero,
    );
    const card = roll(ability.key + "_damage", ability.name + " · Damage");
    const { match } = inspect(
      { entry: ability, effect: "Damage +90", cost: 500 },
      {
        hero,
        book: book({ ...cohort, hero, opener: opener.name, rolls: [card] }),
      },
      { opener, held: [opener] },
    );
    assert.equal(match?.key, card.key, hero);
  }
});

test("Historical preference changes a close choice but cannot invent a price or bypass revive protection", () => {
  const movement = roll(
    "hoodwink_scurry_movement_speed_pct",
    "Scurry · Bonus movement speed",
    { wins: 19, copies: 30 },
  );
  const a = offer("Sharpshooter", "Max damage +440", { cost: 800 }),
    b = offer("Scurry", "Bonus movement speed +12%", { cost: 800 });
  const board = {
    ...settings,
    offers: [a, b],
    gold: 955,
    // A run built around Scurry.
    bought: ["Scurry · Cooldown -10%", "Scurry · Movement speed +12%"],
    book: book({ ...cohort, rolls: [movement] }),
  };
  const withHistory = plan(board);
  assert.equal(withHistory.picks[0]?.entry.name, "Scurry");
  assert.ok(
    withHistory.picks[0].score >
      plan({ ...board, book: undefined }).ranked.find(
        (r) => r.entry === b.entry,
      ).score,
  );
  // The same history cannot pull a Sharpshooter run off its build.
  const settled = plan({
    ...board,
    bought: ["Sharpshooter · Cooldown -10%", "Sharpshooter · Max damage +440"],
  });
  assert.equal(settled.picks[0]?.entry.name, "Sharpshooter");
  assert.equal(withHistory.remaining, 155);
  assert.equal(withHistory.intel.offers[0].key, movement.key);
  const unpriced = plan({ ...board, offers: [b, { ...a, cost: null }] });
  assert.equal(unpriced.picks.length, 0);
  assert.equal(unpriced.intel.offers.length, 0);
  assert.equal(unpriced.route.pin, undefined);
  const urgent = plan({
    ...board,
    lives: 0,
    context: { role: "tank" },
    offers: [...board.offers, offer("Extra life", undefined, { cost: 700 })],
  });
  assert.equal(urgent.picks[0].entry.name, "Extra life");
  assert.equal(urgent.intel.offers[0].bonus, 0);
});
test("A tracked community-only card competes as a core purchase against an expensive future roll", () => {
  const sharpshooter = roll(
    "hoodwink_sharpshooter_max_damage",
    "Sharpshooter · Max damage",
  );
  const sharp = offer("Sharpshooter", "Max damage +440");
  const board = {
    ...settings,
    offers: [sharp],
    gold: 971,
    // Two augments in, this run is built around Sharpshooter.
    bought: ["Sharpshooter · Cooldown -10%", "Sharpshooter · Max damage +440"],
    book: book({ ...cohort, rolls: [...cohort.rolls, sharpshooter] }),
  };
  assert.equal(plan({ ...board, book: undefined }).route.pin, undefined);
  const { pin } = plan(board).route;
  assert.equal(pin.name, "Sharpshooter");
  assert.equal(pin.shortfall, 29);
  assert.match(pin.reason, /14\/20/);
  const next = plan({
    ...board,
    gold: 1650,
    offers: [sharp, { ...acorn, cost: 3000 }],
    pin,
  });
  assert.equal(next.picks[0]?.entry.name, sharp.entry.name);
  assert.equal(next.remaining, 650);
  assert.equal(next.route.pin?.name, acorn.entry.name);
  const stale = plan({
    ...board,
    gold: 1650,
    offers: [
      { ...sharp, effect: "Max damage +220" },
      { ...acorn, cost: 3000 },
    ],
    pin,
  });
  assert.ok(stale.route.notes.some((t) => t.includes("changed")));
  assert.ok(
    stale.ranked.every(
      (r) => !r.reasons.some((t) => t.includes("tracked price and augment")),
    ),
  );
  const final = plan({ ...board, context: { stage: "final" } });
  assert.equal(final.route.pin, undefined);
  assert.equal(final.intel.offers[0].bonus, 0);
});
test("Keep field punctuation separate from modifier separators and bind enemy slow to the identified skill", () => {
  for (const [label, base] of [
    ["Flux · Damage/heal per second", "Damage/heal per second +40"],
    [
      "Afterburner · Movespeed (heroes) / Movespeed (creeps)",
      "Movespeed (heroes) +2 / Movespeed (creeps) +1",
    ],
    [
      "Battle Stance · Armor per 30 attack speed",
      "Armor per 30 attack speed +0.3",
    ],
    ["Call Down · Radius / Missile slow", "Radius +75 / Missile slow +20%"],
    ["Torrent · Radius / Move slow", "Radius +75 / Move slow -15%"],
  ]) {
    const title = label.split(" · ")[0],
      ability = catalog.find((e) => e.kind === "ability" && e.name === title);
    const hero = ability.hero;
    const testRoll = roll(ability.key + "_fixture", label);
    const { match } = inspect(
      { entry: ability, effect: base, cost: 1200 },
      { hero, book: book({ ...cohort, hero, rolls: [testRoll] }) },
    );
    assert.equal(match?.key, testRoll.key, label);
  }
});
test("A frequent side roll may be pin-worthy without becoming a mandatory purchase", () => {
  const movement = roll(
    "hoodwink_scurry_movement_speed_pct",
    "Scurry · Bonus movement speed",
    { wins: 13, copies: 15, stacked: 2, hosts: [] },
  );
  const other = offer("Scurry", "Bonus movement speed +12%", { cost: 990 });
  const board = {
    ...settings,
    book: book({ ...cohort, rolls: [movement, bounce] }),
    gold: 3900,
    offers: [{ ...acorn, cost: 1500 }, other],
  };
  const r = plan(board);
  assert.ok(r.intel.offers.find((x) => x.name === "Scurry").bonus >= 4);
  assert.deepEqual(
    r.picks.map((p) => p.entry.name),
    ["Acorn Shot"],
  );
  assert.equal(r.route.pin, undefined);
});

test("Learned scores follow wins against round 15 losses, not popularity", () => {
  const learned = (rolls) => {
    const b = book({ ...cohort, rolls });
    b.meta.learned = { accuracy: 0.59, before: 0.51, matches: 1000 };
    return { book: b };
  };
  const up = inspect(acorn, learned([{ ...bounce, lift: 0.2 }]));
  assert.equal(up.match.bonus, 4);
  assert.match(
    up.match.reason,
    /70% of wins and 20% of round 15 losses with Seed Repeater/,
  );
  // Popular in wins, but no more than in losses.
  const flat = inspect(acorn, learned([{ ...bounce, lift: 0.01 }]));
  assert.equal(flat.match.bonus, 0);
  // Too little data for a learned value earns nothing.
  assert.equal(inspect(acorn, learned([bounce])).match.bonus, 0);
  // A second copy is judged on carrying two or more.
  const again = inspect(acorn, {
    ...learned([{ ...bounce, lift: 0.4, again: 0.1 }]),
    augments: ["Acorn Shot · Bounce count +2"],
  });
  assert.equal(again.match.bonus, 2);
  // Without a passed test the book carries no learned flag.
  const unproven = inspect(acorn, {
    book: book({ ...cohort, rolls: [{ ...bounce, lift: -1 }] }),
  });
  assert.ok(unproven.match.bonus > 0);
});
test("A weak record never counts against the opening souvenir's own build", () => {
  const b = book({
    ...cohort,
    rolls: [
      { ...bounce, lift: -0.3 },
      { ...chance, lift: -0.1 },
      roll(
        "hoodwink_scurry_movement_speed_pct",
        "Scurry · Bonus movement speed",
        {
          lift: -0.3,
        },
      ),
      roll("hoodwink_bushwhack_radius", "Bushwhack · Radius", { lift: 0.3 }),
    ],
  });
  b.meta.learned = { accuracy: 0.59, before: 0.51, matches: 1000 };
  assert.equal(inspect(acorn, { book: b }).match.bonus, 0);
  const scurry = offer("Scurry", "Bonus movement speed +12%");
  assert.equal(inspect(scurry, { book: b }).match.bonus, -4);
  // It cannot push an offer below the buying line either.
  assert.equal(inspect({ ...scurry, score: 43 }, { book: b }).row.score, 42);
  assert.deepEqual(
    inspect(acorn, { book: b }).intel.chase.map((r) => r.label.split(" · ")[0]),
    ["Seed Repeater", "Acorn Shot", "Bushwhack"],
  );
});
