import assert from "node:assert/strict";
import test from "node:test";
import { readRescue } from "../src/rescue-read.ts";

const word = (text, x, y, h = 17) => ({
  text,
  x: 1720 + x - 30,
  y: y - h / 2,
  w: 60,
  h,
});
const action = (name, body, footer) => [name, body, footer];
const leave = action("LEAVE");
const gold = action("TAKE THE GOLD", "Receive 500 gold.");
// Full-size observations are centered at x=44 and 385 for two choices,
// or -126, 215 and 556 for three. Use a different scale in the second pass.
function frame(npc, lines, intro = "Thanks for saving me!") {
  const center = -170.5 * lines.length;
  const words = [word(npc, center, 475, 30), word(intro, center, 515, 19)];
  for (const [i, [title, body, footer]] of lines.entries()) {
    const x = 215 + (i - (lines.length - 1) / 2) * 341;
    words.push(word(title, x, 601));
    if (body) words.push(word(body, x, 636));
    if (footer) words.push(word(footer, x - 25, 899, 24));
  }
  return { width: 3440, height: 1440, preview: "", words };
}
function check(scan, npc, keys) {
  const result = readRescue(scan);
  assert.equal(result?.npc, npc);
  assert.equal(result?.reliable, true, JSON.stringify(result));
  assert.deepEqual(
    result.choices.map((c) => c.key),
    keys,
  );
  const small = structuredClone(scan);
  small.height = 1080;
  small.width = 1920;
  for (const w of [...small.words, ...(small.componentWords ?? [])]) {
    w.x = 960 + (w.x - 1720) * 0.75;
    w.y *= 0.75;
    w.h *= 0.75;
    w.w *= 0.75;
  }
  assert.deepEqual(readRescue(small), result);
  return result.choices;
}
const reject = (s) => assert.notEqual(readRescue(s)?.reliable, true);
test("Zappy, Keeno and Bashy require the complete stat amounts in their own cards", () => {
  const spells = action(
    "SPELL AMPLIFICATION AUGMENT",
    "Gain 8% Spell Amplification",
  );
  const magic = action("MAGIC RESISTANCE AUGMENT", "Gain 15% Magic Resistance");
  const z = frame("ZAPPY", [spells, magic, gold]);
  assert.equal(
    check(z, "Zappy", ["spell_amp", "magic_resistance", "gold"])[2].gold,
    500,
  );
  z.words[3].text = "Gain Spell Amplification";
  reject(z);
  z.componentWords = [word("Gain 8% Spell Amplification", -126, 636)];
  check(z, "Zappy", ["spell_amp", "magic_resistance", "gold"]);
  z.words[3].text = "Gain 18% Spell Amplification";
  reject(z);
  z.componentWords[0].x += 341;
  reject(z);
  const cdr = action(
    "COOLDOWN REDUCTION AUGMENT",
    "Gain 9% Cooldown Reduction but lose 30 Area of Effect",
  );
  const area = action(
    "AREA OF EFFECT AUGMENT",
    "Gain 65 Area of Effect but lose 8% Cooldown Reduction",
  );
  check(frame("KEENO", [area, gold, cdr]), "Keeno", [
    "aoe_bonus",
    "gold",
    "cooldown_reduction",
  ]);
  const clipped = frame("KEENO", [cdr, area, gold]);
  clipped.words[2].text = "COOLDOWN REDUCTION";
  clipped.words[3].text =
    "AUGMENT Gain 9% Cooldown Reduction but lose 30 Area of Effect";
  clipped.componentWords = [
    word("Gain 9% Cooldown Reduction but lose 30 Area of", -126, 652),
  ];
  check(clipped, "Keeno", ["cooldown_reduction", "aoe_bonus", "gold"]);
  clipped.componentWords[0].text =
    "Gain 9% Cooldown Reduction but lose 35 Area of";
  reject(clipped);
  reject(frame("KEENO", [area, gold, area]));
  reject(
    frame("KEENO", [
      area,
      gold,
      action(
        "COOLDOWN REDUCTION AUGMENT",
        "Gain 9% Cooldown Reduction but gain 30 Area of Effect",
      ),
    ]),
  );
  const bash = frame("BASHY", [
    action(
      "GLASS CANNON AUGMENT",
      "Deal 10% more damage but take 10% more damage",
    ),
    gold,
  ]);
  check(bash, "Bashy", ["glass_cannon", "gold"]);
  bash.words[3].text = "Deal 10% more damage but take 10% less damage";
  reject(bash);
});
test("Fortuna separates the range from the guarantee, even without an act gold card", () => {
  const f = frame("FORTUNA", [
    action(
      "Reach for the Chest",
      "Receive a random amount of gold between 100 and 1,000.",
    ),
    action("Safe Option", "Receive 300 gold."),
  ]);
  const c = check(f, "Fortuna", ["random_gold", "safe"]);
  assert.equal(c[0].gold, undefined);
  assert.equal(c[1].gold, 300);
  f.words[3].text = "Receive a random amount of gold between 100 and 100.";
  reject(f);
});
test("Splashy accepts a masked name only when both stat cards and the rescue introduction agree", () => {
  const s = frame(
    "Than",
    [
      action("PLUNGEAUGMENT", "Gain 30 Intelligence and lose 20 Strength"),
      action("SPLASH AUGMENT", "Gain IO Intelligence and lose 5 Agility"),
      action("Take the Gold", "Receive 750 gold."),
    ],
    "Tha or saving me!",
  );
  const [a, b, money] = check(s, "Splashy", ["plunge", "splash", "gold"]);
  assert.equal(a.gain, "Intelligence");
  assert.equal(a.loss, "Strength");
  assert.equal(b.loss, "Agility");
  assert.equal(money.gold, 750);
  s.words[5].text = "Gain 10 Agility and lose 5 Agility";
  reject(s);
  s.words[5].text = "Gain 10 Agility and lose 5 Strength";
  check(s, "Splashy", ["plunge", "splash", "gold"]);
  s.words[1].text = "Choose your reward!";
  assert.equal(readRescue(s), undefined);
});
test("Asmodeal identifies only the visible deal and requires the maximum slot cost", () => {
  const deal = frame(
    "S ODEAL",
    [action("Gold", "Trade 1 max life slot for 800 gold."), leave],
    "an Flea Market",
  );
  const c = check(deal, "Asmodeal", ["trade_gold", "leave"]);
  assert.equal(c[0].gold, 800);
  deal.words[3].text = "Trade 1 life for 800 gold.";
  reject(deal);
  deal.words[3].text = "Trade 1 max life slot for gold.";
  reject(deal);
  check(
    frame(
      "ASMODEAL",
      [
        action(
          "Hexed Bargain Augment",
          "Trade 1 max life slot for a Hexed Bargain augment: -10% Shop Cost, -15% Max Mana.",
        ),
        leave,
      ],
      "Faustian Flea Market",
    ),
    "Asmodeal",
    ["trade_shop_discount", "leave"],
  );
  check(
    frame(
      "ASMODEAL",
      [
        action(
          "Unwavering Condition",
          "Lose 1 max life, receive Unwavering Condition.",
        ),
        leave,
      ],
      "Faustian Flea Market",
    ),
    "Asmodeal",
    ["trade_unwavering_condition", "leave"],
  );
});
test("Eggmund reads the actual party payout for each quest phase", () => {
  const egg = frame(
    "Eggmund",
    [
      action(
        "Take the Egg",
        "The egg reduces the healing you receive and breaks if you die. Bring it back to me after the next boss and everyone in your party receives 500 gold.",
      ),
      leave,
    ],
    "I have a quest for you",
  );
  assert.equal(check(egg, "Eggmund", ["take_egg", "leave"])[0].gold, 500);
  egg.words[3].text = egg.words[3].text.replace("500", "00");
  reject(egg);
  const turn = action(
    "TURN IN THE EGG",
    "You did it! Everyone in your party receives 500 gold.",
  );
  const more = action(
    "Double or Nothing",
    "Keep the egg until after the next boss. Bring it back to me then and everyone in your party receives 1,000 gold instead. If it breaks, you get nothing.",
  );
  assert.deepEqual(
    check(frame("Eggmund", [turn, more], "I have a quest for you"), "Eggmund", [
      "turn_in_egg",
      "double_or_nothing",
    ]).map((c) => c.gold),
    [500, 1000],
  );
  check(frame("Eggmund", [turn], "I have a quest for you"), "Eggmund", [
    "turn_in_egg",
  ]);
  check(
    frame(
      "Eggmund",
      [action("Leave", "You have no egg. Leave.")],
      "I have a quest for you",
    ),
    "Eggmund",
    ["no_egg"],
  );
});
test("Paid services require the actual quote and distinguish a return visit", () => {
  const shifty = frame(
    "—",
    [
      action(
        "FILL AUGMENT SLOTS",
        "Leave your item with me. I'll return in 2 stages with every empty augment slot filled.",
        "1,200",
      ),
      leave,
    ],
    "nt andit",
  );
  assert.equal(check(shifty, "Shifty", ["fill", "leave"])[0].price, 1200);
  shifty.words[4].x += 341;
  reject(shifty);
  check(
    frame(
      "Shifty",
      [
        action(
          "Collect your Mage Slayer",
          "All empty sockets now have augments",
        ),
      ],
      "The Contrabandit",
    ),
    "Shifty",
    ["collect"],
  );
  check(
    frame(
      "Smitty",
      [
        action(
          "Tune Augments",
          "Transform all augments on an item to affect one random ability or souvenir. Rarities stay the same.",
          "840",
        ),
        leave,
      ],
      "Augment Architect",
    ),
    "Smitty",
    ["reroll", "leave"],
  );
  const ditto = frame(
    "Ditto",
    [
      action(
        "Duplicate Augment",
        "Duplicate a random augment on an item.",
        "1,010",
      ),
      leave,
    ],
    "Augment Duplicator",
  );
  assert.equal(check(ditto, "Ditto", ["duplicate", "leave"])[0].price, 1010);
  ditto.words[4].text = "1,01";
  reject(ditto);
  ditto.words[4].text = "-1010";
  reject(ditto);
});
test("Recycleseus rejects a missing destruction warning and keeps hover separate from sale proceeds", () => {
  const s = frame(
    "Recycleseus",
    [
      action(
        "Scrap Item",
        "Extract all augments on your item but it is destroyed in the process.",
      ),
      leave,
    ],
    "Got something for the scrap heap?",
  );
  check(s, "Recycleseus", ["scrap", "leave"]);
  s.words[3].text = "Extract all augments.";
  reject(s);
  s.words.splice(2, 2, word("CHOOSEAN ITEM", 43, 560, 18));
  s.words.push(
    word("SHAWL", 176, 669, 21),
    word("ABILITY:", 66, 736, 14),
    word("AUGMENTS", 535, 735, 13),
    word("ACORN SHOT", 564, 769, 13),
    word("BONUS DAMAGE:", 562, 801, 13),
    word("+90", 655, 801, 12),
    word("BASE DAMAGE:", 553, 820, 12),
    word("+10%", 644, 820, 12),
    word("UNCOMMON", 645, 853, 12),
    word("Sell Price: 712", 95, 893, 14),
  );
  const b = readRescue(s);
  assert.equal(b?.selecting, true);
  assert.equal(b.hovered, "SHAWL");
  assert.equal(
    b.hoveredEffect,
    "Acorn Shot · Bonus Damage +90 / Base Damage +10%",
  );
  assert.equal(b.choices[0].price, undefined);
  s.words.push(word("AUGMENTS", 640, 857, 12));
  assert.equal(readRescue(s).hovered, undefined);
});
test("Doozy reads the two independent inline quotes, including the frame behind his animation", () => {
  const d = frame(
    "—",
    [
      action("+1 ITEM CHARGEAUGMENT", "2,000"),
      action("AUGMENT AMPLIFIER", "1,000"),
      leave,
    ],
    "Take lick!",
  );
  assert.deepEqual(
    check(d, "Doozy", [
      "item_extra_charge",
      "universal_amplifier",
      "leave",
    ]).map((c) => c.price),
    [2000, 1000, undefined],
  );
  d.words[5].x -= 341;
  reject(d);
  d.words[5].x += 341;
  d.words.push(word("1,500", 215, 897, 24));
  reject(d);
});
test("Doozy keeps a confirmed price through a matching tooltip and yields to placement immediately", () => {
  const s = frame(
    "DOOZY",
    [
      action("+1 Item Charge Augment", "2,000"),
      action("AUGMENTAMP*IER", "1,000"),
      leave,
    ],
    "Take what you lick!",
  );
  reject(s);
  s.words.push(
    word("AUGMENT AMPLIFIER", 400, 487, 14),
    word("AUGMENT POWER: +25%", 430, 519, 13),
  );
  check(s, "Doozy", ["item_extra_charge", "universal_amplifier", "leave"]);
  s.words.push(word("Choose a socket to apply this augment to", 562, 935, 17));
  assert.equal(readRescue(s), undefined);
});
test("Rubick supports both purchases and an item handoff without inventing a sale value", () => {
  const f = frame(
    "Rubick",
    [
      action("Purchase the Tome", "500"),
      action("Purchase the Scroll", "250"),
      leave,
    ],
    "The Grand Magus",
  );
  assert.deepEqual(
    check(f, "Rubick", ["tome", "scroll", "leave"]).map((c) => c.price),
    [500, 250, undefined],
  );
  f.words[3].text = "";
  reject(f);
  const give = frame(
    "Rubick",
    [action("Rather.. curious?", "What do you offer me?"), leave],
    "The Grand Magus",
  );
  assert.equal(
    check(give, "Rubick", ["give_item", "leave"])[0].gold,
    undefined,
  );
});
test("A quest name in the objective list, the shop or a tool tooltip cannot trigger a board", () => {
  const s = frame(
    "Shifty",
    [
      action(
        "FILL AUGMENT SLOTS",
        "Leave your item with me. I'll return in 2 stages with every empty augment slot filled.",
        "1,200",
      ),
      leave,
    ],
    "The Contrabandit",
  );
  for (const w of s.words) w.y += 275;
  assert.equal(readRescue(s), undefined);
  const other = {
    width: 3440,
    height: 1440,
    words: [
      word("Talk to Eggmund", -342, 475),
      word("Shop", -342, 515),
      word("Augment Amplifier", 215, 618),
      word("1,000", 215, 660),
    ],
  };
  assert.equal(readRescue(other), undefined);
  const random = frame(
    "Asmodeal",
    [action("Boots of Speed", "450"), action("Ring of Health", "700")],
    "Shop",
  );
  assert.equal(readRescue(random), undefined);
});
