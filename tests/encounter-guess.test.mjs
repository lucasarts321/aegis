import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { panels, suggestEncounter } from "../src/encounter-guess.ts";
import { readRescue } from "../src/rescue-read.ts";
import { rescueAdvice } from "../src/rescue-advice.ts";
import { RescueWatch } from "../src/rescue-watch.ts";
import { readable, Stability, unreadNote } from "../src/autofill.ts";
import { recognize } from "../src/vision.ts";
import { unfamiliarExit } from "../src/unfamiliar.ts";

// Titles, greetings and descriptions follow Dota's English game text.
const word = (text, x, y, h = 17) => ({
  text,
  x: 1720 + x - 30,
  y: y - h / 2,
  w: 60,
  h,
});
const saved = "Thanks for saving me!";
const leave = ["LEAVE"];
const gold = ["TAKE THE GOLD", "Receive 500 gold."];
const boards = {
  Zappy: [
    saved,
    ["SPELL AMPLIFICATION AUGMENT", "Gain 8% Spell Amplification"],
    ["MAGIC RESISTANCE AUGMENT", "Gain 15% Magic Resistance"],
    gold,
  ],
  Keeno: [
    saved,
    [
      "COOLDOWN REDUCTION AUGMENT",
      "Gain 9% Cooldown Reduction but lose 30 Area of Effect",
    ],
    [
      "AREA OF EFFECT AUGMENT",
      "Gain 65 Area of Effect but lose 8% Cooldown Reduction",
    ],
    gold,
  ],
  Splashy: [
    saved,
    ["PLUNGE AUGMENT", "Gain 30 Agility and lose 20 Strength"],
    ["SPLASH AUGMENT", "Gain 10 Agility and lose 5 Strength"],
    gold,
  ],
  Bashy: [
    saved,
    ["GLASS CANNON AUGMENT", "Deal 10% more damage but take 10% more damage"],
    gold,
  ],
  Fortuna: [
    saved,
    [
      "REACH FOR THE CHEST",
      "Receive a random amount of gold between 100 and 1000.",
    ],
    ["SAFE OPTION", "Receive 300 gold."],
  ],
  Doozy: [
    "Take what you lick!",
    ["+1 ITEM CHARGE AUGMENT", "2,000"],
    ["AUGMENT AMPLIFIER", "1,000"],
    leave,
  ],
  Smitty: [
    "Augment Architect",
    [
      "TUNE AUGMENTS",
      "Transform all augments on an item to affect one random ability or souvenir. Rarities stay the same.",
      "1,200",
    ],
    leave,
  ],
  Ditto: [
    "Augment Duplicator",
    ["DUPLICATE AUGMENT", "Duplicate a random augment on an item.", "1,010"],
    leave,
  ],
  Recycleseus: [
    "Got something for the scrap heap?",
    [
      "SCRAP ITEM",
      "Extract all augments on your item but it is destroyed in the process.",
    ],
    leave,
  ],
  Shifty: [
    "The Contrabandit",
    [
      "FILL AUGMENT SLOTS",
      "Leave your item with me. I'll return in 2 stages with every empty augment slot filled.",
      "1,200",
    ],
    leave,
  ],
  Asmodeal: [
    "Faustian Flea Market",
    ["GOLD", "Trade 1 max life slot for 800 gold."],
    leave,
  ],
  Eggmund: [
    "I have a quest for you",
    [
      "TAKE THE EGG",
      "The egg reduces the healing you receive and breaks if you die. Bring it back to me after the next boss and everyone in your party receives 500 gold.",
    ],
    leave,
  ],
  Rubick: [
    "The Grand Magus",
    ["PURCHASE THE TOME", "500"],
    ["PURCHASE THE SCROLL", "250"],
    leave,
  ],
};
// Tubby and Pogo wrap their text on fixed lines.
const wrapped = {
  Tubby: [
    [-512, 475, "TUBBY", 30],
    [-512, 515, saved],
    [-126, 619, "GROW AUGMENT"],
    [-126, 653, "Gain 25% Max HP but lose 15"],
    [-126, 683, "Movement Speed"],
    [215, 619, "SHRINK AUGMENT"],
    [215, 653, "Gain 65 Movement Speed but"],
    [215, 683, "lose 10% Max HP"],
    [556, 601, "TAKE THE GOLD"],
    [556, 636, "Receive 500 gold."],
  ],
  Pogo: [
    [-512, 475, "POGO", 30],
    [-512, 515, saved],
    [-126, 601, "RANDOM AUGMENT"],
    [-126, 636, "Receive a random augment of a"],
    [-126, 666, "random rarity."],
    [215, 601, "AUGMENT UPGRADER"],
    [215, 636, "Receive a tool that lets you"],
    [215, 666, "upgrade an augment by 1 rarity."],
    [556, 601, "2 AUGMENT CLEANSERS"],
    [556, 636, "Receive tools that cleanse"],
    [556, 666, "Eldritch curses from an"],
    [556, 696, "augment."],
  ],
  Crumpy: [
    [-341, 475, "CRUMPY", 30],
    [-341, 515, "Choose your reward!"],
    [44, 601, "RECEIVE A RANDOM SOUVENIR"],
    [385, 601, "LEAVE"],
  ],
};
function frame(npc) {
  if (wrapped[npc])
    return {
      width: 3440,
      height: 1440,
      preview: "",
      words: wrapped[npc].map(([x, y, text, h]) => word(text, x, y, h)),
    };
  const [intro, ...cards] = boards[npc],
    left = -170.5 * cards.length;
  return {
    width: 3440,
    height: 1440,
    preview: "",
    words: [
      word(npc.toUpperCase(), left, 475, 30),
      word(intro, left, 515, 19),
      ...cards.flatMap(([title, body, footer], i) => {
        const x = 215 + (i - (cards.length - 1) / 2) * 341;
        return [
          word(title, x, 601),
          ...(body ? [word(body, x, 636)] : []),
          ...(footer ? [word(footer, x - 25, 899, 24)] : []),
        ];
      }),
    ],
  };
}
const names = [...Object.keys(boards), ...Object.keys(wrapped)];
const input = {
  hero: "Spirit Breaker",
  context: {},
  lives: 1,
  gold: 3000,
  gear: [],
  inventory: [],
};
const without = (scan, ...drop) => ({
  ...scan,
  words: scan.words.filter((w) => !drop.includes(w)),
});

test("Every encounter reads exactly when its whole panel is visible", () => {
  assert.deepEqual(names.toSorted(), Object.keys(panels).toSorted());
  for (const npc of names) {
    const b = suggestEncounter(frame(npc), []);
    assert.equal(b?.npc, npc);
    assert.equal(b.reliable, true, npc);
    assert.equal(b.unsure, undefined);
    assert.deepEqual(b, readRescue(frame(npc), []));
  }
});

test("Hiding any one piece of any panel still names the encounter and suggests a choice", () => {
  for (const npc of names) {
    const whole = frame(npc);
    for (const lost of whole.words) {
      const scan = without(whole, lost),
        b = suggestEncounter(scan, []),
        hint = npc + " without " + lost.text;
      assert.equal(b?.npc, npc, hint);
      const call = rescueAdvice(b, input);
      if (b.reliable) continue;
      assert.ok(b.unsure.length, hint);
      // A best effort is labelled and never counted as a verified pick.
      assert.match(call.title, /^Likely: /, hint);
      assert.equal(call.pick, undefined, hint);
      assert.doesNotMatch(JSON.stringify(call), /undefined|NaN|Infinity/);
      assert.ok(
        b.choices.some((c) => c.name === call.lean) ||
          /Inspect|Keep|Protect|Pass on|random souvenir/.test(call.title),
        hint + ": " + call.title,
      );
    }
  }
});

test("Unread prices, payouts and attributes are named, never filled in", () => {
  const smitty = frame("Smitty");
  const b = suggestEncounter(without(smitty, smitty.words[4]), []);
  assert.deepEqual(b.unsure, ["Tune Augments price"]);
  assert.equal(b.choices[0].price, undefined);
  assert.match(rescueAdvice(b, input).detail, /Check Tune Augments price/);
  const keeno = frame("Keeno");
  const k = suggestEncounter(without(keeno, keeno.words[7]), []);
  assert.deepEqual(k.unsure, ["the gold amount"]);
  assert.equal(k.choices.at(-1).gold, undefined);
  const splashy = frame("Splashy");
  splashy.words[3].text = "Gain 30";
  const s = suggestEncounter(splashy, []);
  assert.equal(s.choices[0].gain, undefined);
  assert.equal(rescueAdvice(s, input).lean, "Take the Gold");
});

test("Keeno reads from the card names when the model covers the name and greeting", () => {
  const scan = frame("Keeno");
  // Real OCR from 2026-12-22: the character's crest crossed the name.
  scan.words[0].text = "0<EEN0";
  scan.words[1].text = "Vanks for saving me!";
  assert.equal(readRescue(scan)?.npc, "Keeno");
  assert.equal(readRescue(scan).reliable, true);
  scan.words[1].text = "Choose your reward!";
  assert.equal(readRescue(scan), undefined);
});

test("Quest text, chat, the shop and socket prompts never become an encounter", () => {
  const scan = frame("Shifty");
  for (const words of [
    [word("Talk to Eggmund", -342, 475), word("LEAVE", 385, 601)],
    [word("KEENO", -512, 475, 30)],
    [word(saved, -512, 515), word("TAKE THE GOLD", 556, 601)],
    scan.words.map((w) => ({ ...w, y: w.y + 275 })),
  ])
    assert.equal(suggestEncounter({ ...scan, words }, []), undefined);
  const prompt = frame("Doozy");
  prompt.words.push(word("Choose a socket to apply this to", 540, 934));
  prompt.words.splice(2, 1);
  assert.notEqual(suggestEncounter(prompt, [])?.unsure?.length > 0, true);
});

test("A verified panel stays verified under a tooltip, and quotes survive item selection", () => {
  const gate = new RescueWatch(),
    whole = suggestEncounter(frame("Smitty"), []);
  const partial = suggestEncounter(
    without(frame("Smitty"), frame("Smitty").words[4]),
    [],
  );
  const hidden = {
    ...partial,
    choices: partial.choices.map((c) => ({ ...c })),
  };
  delete hidden.choices[0].price;
  hidden.unsure = ["Tune Augments price"];
  hidden.reliable = false;
  assert.equal(gate.step(whole, 0), null);
  assert.equal(gate.step(whole, 500), whole);
  assert.equal(gate.step(hidden, 1000), undefined);
  assert.equal(gate.step(whole, 1500), undefined);
  const select = {
    npc: "Smitty",
    reliable: true,
    selecting: true,
    choices: [{ key: "reroll", name: "Tune Augments", effect: "One target" }],
  };
  assert.equal(gate.step(select, 2000), null);
  assert.equal(gate.step(select, 2500).choices[0].price, 1200);
  assert.equal(gate.step({ ...select, npc: "Ditto" }, 3000), null);
  assert.equal(
    gate.step({ ...select, npc: "Ditto" }, 3500).choices[0].price,
    undefined,
  );
  // A best effort stays up while the complete read settles, then yields to it.
  const late = new RescueWatch();
  assert.equal(late.step(hidden, 0), null);
  assert.equal(late.step({ ...hidden, unsure: ["x"] }, 500).reliable, false);
  assert.equal(late.step(whole, 1000), undefined);
  assert.equal(late.step(whole, 1500), whole);
});

const entries = JSON.parse(
  readFileSync(new URL("../reference/midway/catalog.json", import.meta.url)),
).map((e) => ({ ...e, collection: "midway" }));
const at = (text, x, y) => ({
  text,
  x: x - text.length * 5,
  y: y - 7,
  w: text.length * 10,
  h: 14,
});
const crumpy = (first, last) => ({
  width: 3440,
  height: 1440,
  words: [
    at("CRUMPY", 1089, 430),
    at("Choose your reward!", 1090, 470),
    at("CLASZUREME CLOAK", 1512, 556),
    at("FISHING POLE", 1935, 556),
    at("RARE SOUVENIR AUGMENT", 2357, 556),
    at(first, 1512, 957),
    at("LOSE 3 ALL STATS.", 1935, 957),
    at(last, 2357, 957),
  ],
});
const reward = (...costs) =>
  recognize(crumpy(...costs), entries, "Spirit Breaker");
test("Crumpy understands every Eldritch cost in the game text", () => {
  for (const [line, effect] of [
    ["LOSE 5% ATTACK SPEED.", "Attack speed -5%"],
    ["LOSE 4% BASE ATTACK DAMAGE.", "Base attack damage -4%"],
    ["LOSE 3% MOVEMENT SPEED.", "Movement speed -3%"],
    ["LOSE 4% SPELL AMPLIFICATION.", "Spell amplification -4%"],
    ["LOSE 7% MAX HEALTH.", "Max health -7%"],
    ["LOSE 7% MAX MANA.", "Max mana -7%"],
    ["SHOP ITEMS COST 3% MORE GOLD.", "Shop item cost +3%"],
    ["LOSE 6 STRENGTH.", "Strength -6"],
    ["LOSE 6 AGILITY.", "Agility -6"],
    ["LOSE 6 INTELLIGENCE.", "Intelligence -6"],
  ]) {
    const r = reward(line, "ALL STATS: -2");
    assert.equal(r.offers[0].effect, effect);
    assert.equal(r.reliable, true, line);
  }
  for (const [line, effect] of [
    ["MOVEMENT SPEED: -4", "Movement speed -4"],
    ["DAMAGE: -5", "Damage -5"],
    ["SPELL AMPLIFICATION: -2%", "Spell amplification -2%"],
    ["ATTACK SPEED: -10", "Attack speed -10"],
    ["HEALTH: -75", "Health -75"],
    ["MANA: -30", "Mana -30"],
    ["SHOP ITEM COST: +1%", "Shop item cost +1%"],
    ["STRENGTH: -3", "Strength -3"],
    ["AGILITY: -3", "Agility -3"],
    ["INTELLIGENCE: -3", "Intelligence -3"],
  ]) {
    const r = reward("LOSE 6 AGILITY.", line);
    assert.equal(r.offers[2].effect, effect);
    assert.equal(r.reliable, true, line);
  }
  // A lost percent sign is still a doubtful read.
  assert.equal(reward("LOSE 5 ATTACK SPEED.", "ALL STATS: -2").reliable, false);
});

test("A Crumpy card with an unread cost can still be compared, with a note", () => {
  const r = reward("LOSE ATTACK SPEED.", "ALL STATS: -2");
  assert.equal(new Stability().step(r), "review");
  const rest = readable(r);
  assert.equal(rest.offers.length, 3);
  assert.equal(rest.offers[0].effect, undefined);
  assert.match(unreadNote(r, rest), /cost of Claszureme Cloak\./);
});

test("A tooltip keeps a verified shop only while every visible price agrees", () => {
  const offer = (id, price, confidence = 1) => ({
    id,
    name: id,
    price,
    confidence,
  });
  const shop = {
    round: "shop",
    reliable: true,
    warnings: [],
    offers: [offer("a", 100), offer("b", 200), offer("c", 300)],
  };
  const covered = (...offers) => ({
    ...shop,
    reliable: false,
    warnings: ["Hidden."],
    offers,
  });
  const gate = new Stability();
  gate.step(shop);
  assert.equal(gate.step(shop), "apply");
  assert.equal(
    gate.step(covered(offer("a", 100), offer("b", 9, 0.5))),
    "unchanged",
  );
  assert.equal(gate.step(covered(offer("a", 150), offer("b", 200))), "review");
  assert.equal(gate.step(covered(offer("a", 100))), "review");
  const part = covered(offer("a", 100), offer("b", undefined, 0.5));
  assert.deepEqual(
    readable(part).offers.map((o) => o.id),
    ["a"],
  );
  assert.equal(unreadNote(part, readable(part)), "Not compared: b.");
  assert.equal(readable(covered(offer("b", undefined))), undefined);
});

test("An unknown panel only suggests an option that is printed on it", () => {
  const panel = (last) => ({
    width: 3440,
    height: 1440,
    words: [
      word("PENNY", -341, 476, 31),
      word("Here's a prize for you!", -341, 515, 20),
      word("COIN TOSS", 44, 600),
      word("Gain a random prize", 44, 636),
      word(last, 385, 600),
      word("Receive 500 gold.", 385, 636),
    ],
  });
  assert.equal(unfamiliarExit(panel("LEAVE")), "Leave");
  assert.equal(unfamiliarExit(panel("TAKE THE GOLD")), "Take the Gold");
  assert.equal(unfamiliarExit(panel("SPIN")), undefined);
});
