import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { recognize } from "../src/vision.ts";
import { detectComponents } from "../src/components.ts";
import { Stability, useOffers } from "../src/autofill.ts";
import { specials } from "../src/context.ts";
import { fresh } from "../src/run.ts";
const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const box = (text, x, y, h = 6, w = text.length * 4) => ({
  text,
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
});
const template = [
  box("PAVISE", 473, 75, 8),
  box("POWER TREADS", 644, 75, 8),
  box("SOUL BOOSTER", 815, 75, 8),
  box("TOTAL:", 448, 147),
  box("1,250•", 483, 147, 8),
  box("TOTAL:", 620, 147),
  box("996", 653, 147, 8),
  box("TOTAL:", 790, 147),
  box("AUGMENTS", 983, 74),
  box("ACORN SHOT", 944, 96),
  box("1,584", 981, 148, 8),
  box("LIMITED TIME OFFER", 988, 169),
  box("WRAITH BAND", 987, 196),
  box("505", 966, 221, 5),
  box("394", 993, 221),
  box("BOOTS OF SPEED", 641, 174, 6, 56),
  box("GLOVES OF HASTE", 644, 214, 6, 60),
  box("450", 621, 225),
  box("BAND OF ELVENSKIN", 647, 255, 6, 68),
  box("450", 620, 266, 5),
  box("546", 646, 266, 7),
  box("ACORN SHOT", 602, 286),
  box("LIVES", 988, 412),
  box("680", 980, 471),
  box("Gold", 673, 505),
  box("971", 700, 505),
];
function panel(
  words = template,
  prices = [box("3,750", 824, 147, 8)],
  width = 3440,
  height = 1440,
) {
  const scale = height / 611;
  const convert = (w) => ({
    ...w,
    x: (w.x - 730) * scale + width / 2,
    y: w.y * scale,
    h: w.h * scale,
    w: w.w * scale,
  });
  return {
    width,
    height,
    preview: "",
    words: words.map(convert),
    prices: prices.map(convert),
  };
}
const read = (s) => recognize(s, entries, "Hoodwink");
test("four-column shop separates totals, coupons, bought components, bonuses and the HUD", () => {
  for (const [w, h] of [
    [3440, 1440],
    [1920, 1080],
    [2560, 1440],
  ]) {
    const r = read(panel(template, undefined, w, h));
    assert.equal(r.layout, "panel");
    assert(r.reliable);
    assert.deepEqual(
      Object.fromEntries(r.offers.map((o) => [o.name, o.price])),
      {
        Pavise: 1250,
        "Power Treads": 996,
        "Soul Booster": 3750,
        "Acorn Shot": 1584,
        "Wraith Band": 394,
        "Gloves of Haste": 450,
        "Band of Elvenskin": 546,
        "Extra life": 680,
      },
    );
  }
});
test("a missing total or split malformed cost cannot inherit a nearby price", () => {
  const result = read(
    panel(
      [
        ...template,
        box("CLAYMORE", 801, 175, 7, 56),
        box(",", 819, 185, 3),
        box("443", 828, 185, 6),
      ],
      [],
    ),
  );
  assert(!result.reliable);
  assert(
    !result.offers.some((o) => o.name === "Soul Booster" || o.price === 443),
  );
});
test("a colored heart count requires a clear, anchored card and changes the stability signature", () => {
  const scan = panel(),
    raw = read(scan);
  const pixels = {
    width: 1460,
    height: 611,
    data: new Uint8ClampedArray(1460 * 611 * 4),
  };
  function fill(x, r, g, b) {
    for (let dx = -3; dx <= 3; dx++)
      for (let y = 437; y <= 446; y++)
        pixels.data.set([r, g, b, 255], 4 * (y * 1460 + x + dx));
  }
  const readPixels = () =>
    detectComponents(scan, raw, pixels, entries, "Hoodwink");
  assert.equal(readPixels().lives, undefined);
  fill(957, 200, 78, 38);
  fill(973, 48, 25, 15);
  fill(989, 48, 25, 15);
  const one = readPixels();
  assert.equal(one.lives, 1);
  const gate = new Stability();
  assert.equal(gate.step(one), "confirming");
  fill(957, 47, 25, 14);
  const zero = readPixels();
  assert.equal(zero.lives, 0);
  assert.equal(gate.step(zero), "confirming");
  assert.equal(gate.step(zero), "apply");
});
test("a noisy Crumpy title needs independent description evidence and an eligible hero", () => {
  const prizes = [
    box("CRUMPY", 462, 182),
    box("Choose your free souvenir!", 462, 199),
    box("WRNEROS KATANA", 641, 235),
    box("SEED REPEATER", 821, 235),
    box("GATLING CORE", 1000, 235),
    box("LOSE 6 INTELLIGENCE.", 641, 405),
    box("LOSE 3% MOVEMENT SPEED.", 821, 405),
    box("SHOP ITEMS COST 3% MORE GOLD.", 1000, 405),
  ];
  const bad = read(panel(prizes, []));
  assert.equal(bad.reliable, false);
  const good = read(
    panel(
      [
        ...prizes,
        box("Your attacks have a 15% chance to", 640, 251),
        box("critically strike.", 641, 264),
      ],
      [],
    ),
  );
  assert(good.reliable);
  assert.equal(good.offers[0].name, "Yurnero's Katana");
});
test("mixed Crumpy rewards need review and unrelated events stay out", () => {
  const mixed = [
    box("CRUMPY", 462, 182),
    box("Choose your reward!", 462, 199),
    box("SIDE GUNNER", 641, 235),
    box("SLYRAK'S HEART", 821, 235),
    box("RARE SOUVENIR AUGMENT", 1000, 235),
  ];
  const r = read(panel(mixed, []));
  assert.equal(r.reliable, false);
  assert.deepEqual(
    r.offers.map((o) => o.name),
    ["Side Gunner", "Slyrak's Heart", "Rare souvenir augment"],
  );
  assert.equal(r.offers[2].id, "midway/upgrade/random_rare");
  assert.equal(r.offers[2].effect, undefined);
  assert.equal(r.offers[2].price, undefined);
  const gate = new Stability();
  assert.equal(gate.step(r), "review");
  assert.equal(gate.step(r), "review");
  const legendary = read(
    panel(
      [
        ...mixed.slice(0, -1),
        box("LEGENDARY SOUVENIR AUGMENT", 1000, 235),
        box("A random Legendary augment for one", 1000, 251),
        box("of your souvenirs", 1000, 263),
      ],
      [],
    ),
  );
  assert.equal(legendary.reliable, false);
  assert.equal(legendary.offers[2].id, "midway/upgrade/random_legendary");
  assert.equal(legendary.offers[2].effect, undefined);
  const narrative = read(
    panel([...mixed.slice(0, -1), box("RARE SOUVENIR AUGMENT", 1000, 310)], []),
  );
  assert(!narrative.offers.some((o) => o.id.includes("/upgrade/")));
  assert.equal(narrative.reliable, false);
  assert.match(r.warnings.join(" "), /random souvenir augment/);
  assert.equal(read(panel(mixed.slice(1), [])).round, "unknown");
});

const withoutAugment = template.filter(
  (w) => w.text !== "1,584" && w.text !== "ACORN SHOT",
);
test("the paid relic augment and Item Base Stats are distinct from owned cards", () => {
  for (const [label, id, cost, effect, expected] of [
    [
      "SEED REPEATER",
      "relic_dark_carnival_relic_seed_repeater",
      1584,
      "ACORN SHOT CHANCE:",
      "Acorn shot chance",
    ],
    [
      "ITEM BASE STATS",
      "item_stats",
      990,
      "STAT AND PASSIVE BONUSES: +50%",
      "Stat and passive bonuses +50%",
    ],
  ]) {
    const input = [
      ...withoutAugment,
      box(label, 947, 96),
      box(effect, 960, 110),
      box(cost.toLocaleString("en-US"), 981, 149, 8),
    ];
    const r = read(panel(input));
    assert(r.reliable);
    const offer = r.offers.find((o) => o.id === "midway/upgrade/" + id);
    assert.equal(offer.price, cost);
    assert.equal(offer.effect, expected);
    assert(!r.offers.some((o) => o.id.includes("/souvenir/")));
    assert(
      !read(panel(input.slice(0, -1))).offers.some((o) =>
        o.id.includes("/upgrade/"),
      ),
    );
  }
  const foreign = recognize(
    panel([
      ...withoutAugment,
      box("SEED REPEATER", 945, 96),
      box("1,584", 981, 149, 8),
    ]),
    entries,
    "Axe",
  );
  assert(!foreign.offers.some((o) => o.id.includes("/upgrade/")));
});

test("paid ability bonuses and component bonuses stay attached to their own quoted cards", () => {
  const withBonuses = [
    ...template,
    box("BOUNCE", 936, 110),
    box("COUNT:", 966, 110),
    box("+3", 986, 110),
    box("SHAWL", 800, 267, 6, 28),
    box("450", 791, 277, 5),
    box("950*", 824, 277, 7),
    box("ACORN SHOT", 770, 296, 6, 40),
    box("BONUS DAMAGE: +90", 789, 309),
    box("BASE DAMAGE: +10%", 789, 317),
  ];
  for (const [w, h] of [
    [3440, 1440],
    [1920, 1080],
  ]) {
    const r = read(panel(withBonuses, undefined, w, h));
    assert(r.reliable);
    const acorn = r.offers.filter((o) => o.name === "Acorn Shot");
    assert.equal(acorn.length, 1);
    assert.equal(acorn[0].price, 1584);
    assert.equal(acorn[0].effect, "Bounce count +3");
    const shawl = r.offers.find((o) => o.name === "Shawl");
    assert.equal(shawl.price, 950);
    assert.equal(
      shawl.effect,
      "Acorn Shot · Bonus damage +90 / Base damage +10%",
    );
  }
  const missingPrice = read(
    panel(withBonuses.filter((b) => b.text !== "950*")),
  );
  assert(!missingPrice.offers.some((o) => o.name === "Shawl"));
});

test("a direct ability card can include multiple bonuses and a penalty above a shifted price", () => {
  const r = read(
    panel([
      ...withoutAugment,
      box("ACORN SHOT", 944, 96),
      box("BONUS DAMAGE: +90", 966, 110),
      box("BASE DAMAGE: +10%", 966, 118),
      box("ATTACK SPEED: -10", 966, 147),
      box("990", 980, 164),
    ]),
  );
  const offer = r.offers.find((o) => o.name === "Acorn Shot");
  assert.equal(offer.price, 990);
  assert.equal(
    offer.effect,
    "Bonus damage +90 / Base damage +10% / Attack speed -10",
  );
});

test("the same price and name with a different effect needs a fresh confirmation", () => {
  const extra = specials(entries);
  const expanded = [...entries, ...extra];
  const scan = (chance) =>
    panel([
      ...withoutAugment,
      box("SEED REPEATER", 947, 96),
      box("ACORN SHOT CHANCE: +" + chance + "%", 965, 110),
      box("1,584", 981, 149, 8),
    ]);
  const first = read(scan(9));
  const next = recognize(scan(12), expanded, "Hoodwink");
  assert.deepEqual(next, read(scan(12)));
  const gate = new Stability();
  assert.equal(gate.step(first), "confirming");
  assert.equal(gate.step(next), "confirming");
  assert.equal(gate.step(next), "apply");
  const draft = useOffers(fresh("Hoodwink"), next);
  const id = "midway/upgrade/relic_dark_carnival_relic_seed_repeater";
  assert(
    extra.some(
      (e) =>
        e.name === "Seed Repeater augment" &&
        id === [e.collection, e.kind, e.key].join("/"),
    ),
  );
  assert.equal(draft.effects[id], "Acorn shot chance +12%");
  assert.equal(draft.prices[id], "1584");
  assert.deepEqual(draft.souvenirs, []);
  assert(!useOffers(draft, read(panel())).effects?.[id]);
});

// Raised prices and small percentages regularly vanish in the full-screen
// read. These cards are laid out like the shops of a recorded run.
const toGame = (words, height = 1440, width = 3440) =>
  words.map((w) => ({
    ...w,
    x: ((w.x - 730) * height) / 611 + width / 2,
    y: (w.y * height) / 611,
    w: (w.w * height) / 611,
    h: (w.h * height) / 611,
  }));
const extra = [
  box("PLATEMAIL", 639, 300, 6, 50),
  box("ACORN SHOT", 602, 329),
  box("COOLDOWN: -10%", 602, 342, 6, 60),
  box("MANA COST:", 594, 350, 6, 42),
];
function closer(cardPrices, cardWords = []) {
  const height = 1440,
    width = 3440;
  return recognize(
    {
      width,
      height,
      words: toGame([...template, ...extra]),
      prices: toGame([box("3,750", 824, 147, 8)]),
      cardPrices: toGame(cardPrices),
      cardWords: toGame(cardWords),
      preview: "",
    },
    entries,
    "Hoodwink",
  );
}
// This card costs an augment more than the plain item, but shows no text.
const band = "Band of Elvenskin: couldn’t read all of its bonus.";
const plate = (r) => r.offers.find((o) => o.name === "Platemail");
test("A closer read recovers a raised price and its missing percentage", () => {
  const r = closer(
    [box("a", 632, 311), box("1,650", 646, 311, 7), box("e", 664, 311)],
    [box("MANA COST:", 594, 350, 6, 42), box("-7%", 624, 350, 6, 12)],
  );
  assert.equal(plate(r)?.price, 1650);
  assert.match(plate(r).effect, /Cooldown -10% \/ Mana cost -7%/);
  assert(!r.unread?.some((t) => t.startsWith("Platemail")));
});
test("Broken digits are reported and never become a price", () => {
  for (const bad of [
    [box("97", 636, 311, 7), box("5", 648, 311, 7)],
    [box("1", 632, 311, 7, 3), box("BOO", 641, 311, 7)],
    [box("1.2", 640, 311, 7)],
    [box("a", 632, 311)],
  ]) {
    const r = closer(bad);
    assert.equal(plate(r), undefined);
    assert.deepEqual(r.unread, ["Platemail: couldn’t read the price.", band]);
  }
  // An owned part shows no price at all and is not a missed card.
  assert.deepEqual(closer([]).unread, [band]);
});
test("Round thousands survive zeros that look like letters", () => {
  const r = closer([box("1", 632, 311, 7, 3), box(",OOO", 641, 311, 7)]);
  assert.equal(plate(r)?.price, 1000);
});
test("A lost percentage keeps the known half of the bonus", () => {
  const r = closer([box("1,650", 646, 311, 7)]);
  assert.match(plate(r).effect, /Cooldown -10%$/);
  assert.deepEqual(r.unread, [
    "Platemail: couldn’t read all of its bonus.",
    band,
  ]);
});

// The button under every shop.
const reroll = box("RE-ROLL SHOP", 790, 505);
test("A tooltip over most of the shop leaves the rest readable", () => {
  // The Sange tooltip hid two totals and the limited offers in a real run.
  const covered = template.filter(
    (w) =>
      !/^(POWER TREADS|SOUL BOOSTER|996|LIMITED TIME OFFER|WRAITH BAND|505|394)$/.test(
        w.text,
      ) && !(w.text === "TOTAL:" && w.x > 500),
  );
  const r = read(panel([...covered, reroll], [box("1,250", 483, 147, 8)]));
  assert.equal(r.round, "shop");
  assert.equal(r.reliable, false);
  assert.equal(r.offers.find((o) => o.name === "Pavise").price, 1250);
  assert(r.offers.every((o) => Number.isSafeInteger(o.price)));
  assert(!r.warnings.some((w) => /Enter the displayed cost/.test(w)));
});
test("A shop that is still sliding in is not read yet", () => {
  const sliding = template
    .filter((w) => !/^(AUGMENTS|LIMITED TIME OFFER|LIVES)$/.test(w.text))
    .map((w) => ({ ...w, y: w.y - 6 }));
  const r = read(panel([...sliding, reroll], []));
  assert.equal(r.round, "unknown");
  assert.deepEqual(r.offers, []);
});
test("A cleaned price that lost its thousands never wins", () => {
  const words = [
    ...template.filter((w) => !/^(505|394)$/.test(w.text)),
    box("2,106", 995, 221),
  ];
  const price = (cleaned) =>
    read(panel(words, [box(cleaned, 1000, 221)])).offers.find(
      (o) => o.name === "Wraith Band",
    )?.price;
  assert.equal(price("106"), 2106);
  assert.equal(price("2,106"), 2106);
});
test("Item Active Ability is a card of its own", () => {
  const r = read(
    panel([
      ...withoutAugment,
      box("ITEM ACTIVE ABILITY", 955, 96),
      box("ACTIVE ABILITY BONUSES: +30%", 965, 110),
      box("495", 981, 149, 8),
    ]),
  );
  const o = r.offers.find((o) => o.id === "midway/upgrade/item_active");
  assert.equal(o.price, 495);
  assert.match(o.effect, /\+30%/);
  assert(!r.other?.length);
});
test("Craftable from inventory is named only from a clear picture", () => {
  const icons = JSON.parse(readFileSync("src/icons.json", "utf8"));
  const id = "midway/item/guardian_greaves";
  const read = (picture, end = 736) => {
    const scan = panel([
      ...template,
      box("CRAFTABLE", 522, 461, 6, 45),
      box("1,107", end - 10, 463, 7, 20),
    ]);
    const { width, height } = scan;
    const data = new Uint8ClampedArray(width * height * 4);
    if (picture) {
      const rgb = Buffer.from(icons[id], "base64");
      const u = height / 611,
        h = 24 * u,
        w = h * 1.375;
      const left = (end - 20 - 12 - 24 * 1.375 - 730) * u + width / 2,
        top = (463 - 12) * u;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const from =
            3 *
            (Math.min(5, Math.floor((6 * y) / h)) * 6 +
              Math.min(5, Math.floor((6 * x) / w)));
          const to = 4 * (Math.round(top + y) * width + Math.round(left + x));
          for (let c = 0; c < 3; c++) data[to + c] = rgb[from + c];
        }
    }
    const r = detectComponents(
      scan,
      recognize(scan, entries, "Hoodwink"),
      { width, height, data },
      entries,
      "Hoodwink",
    );
    return {
      price: r.offers.find((o) => o.id === id)?.price,
      unread: (r.unread ?? []).filter((t) => t.startsWith("Craftable")),
    };
  };
  assert.deepEqual(read(true), { price: 1107, unread: [] });
  const blank = read(false);
  assert.equal(blank.price, undefined);
  assert.match(blank.unread[0], /1,107.*couldn’t tell which item/);
  // Numbers of a tooltip over the same row are not prices.
  assert.deepEqual(read(false, 800), { price: undefined, unread: [] });
});
