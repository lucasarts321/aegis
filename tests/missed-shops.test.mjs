import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recognize } from "../src/vision.ts";
import { BoardMemory } from "../src/board-memory.ts";
import {
  DecisionLog,
  looksLikeShop,
  npcPanel,
  offersPanel,
} from "../src/decisions.ts";

const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
// Text where the shop panel puts it, on the 611-high reference grid.
const u = 1440 / 611;
const box = (text, x, y, w = text.length * 4.6) => ({
  text,
  x: (x - 730 - w / 2) * u + 1720,
  y: (y - 4) * u,
  w: w * u,
  h: 8 * u,
});
const line = (text, x, y) => {
  let left = x - text.length * 2.3;
  return text.split(" ").map((t) => {
    const b = box(t, left + t.length * 2.3, y);
    left += (t.length + 1) * 4.6;
    return b;
  });
};
const centers = [473, 644, 815];
const prices = ["1,500", "1,600", "1,700"];
function shop(titles, extra = [], totals = prices) {
  return {
    width: 3440,
    height: 1440,
    preview: "",
    words: [
      ...titles.flatMap((t, i) =>
        t ? line(t.toUpperCase(), centers[i], 75) : [],
      ),
      ...totals.flatMap((t, i) =>
        t
          ? [box("TOTAL:", centers[i] - 24, 147), box(t, centers[i] + 10, 147)]
          : [],
      ),
      box("AUGMENTS", 983, 74),
      box("LIMITED", 963, 169),
      box("TIME", 990, 169),
      box("OFFER", 1010, 169),
      box("LIVES", 984, 420),
      ...line("AT MAX LIVES", 984, 471),
      ...extra,
    ],
  };
}
const read = (...a) => recognize(shop(...a), catalog, "Gyrocopter");
const names = (r) => r.offers.map((o) => o.name + " " + o.price).sort();

test("items with several levels under one name don't block the shop", () => {
  for (const name of ["Dagon", "Necronomicon"]) {
    const r = read([name, "Yasha", "Platemail"]);
    assert.ok(r.reliable, r.warnings.join());
    assert.equal(r.offers[0].id, "dota/item/" + name.toLowerCase());
  }
});
test("a limited offer that is also a main card keeps the lower price", () => {
  const offer = (price) => [...line("YASHA", 1004, 200), box(price, 995, 226)];
  const r = read(["Yasha", "Vanguard", "Platemail"], offer("1,350"));
  assert.ok(r.reliable);
  assert.ok(names(r).includes("Yasha 1350"));
  assert.match(r.unread[0], /Yasha: shown at 1,350 and 1,500/);
  // 500 is what is left of 1,500 when the first digit is lost.
  assert.ok(!read(["Yasha", "Vanguard", "Platemail"], offer("500")).reliable);
});
test("part of a title counts only when it fits one item", () => {
  const main = (t) => read([t, "Yasha", "Platemail"]);
  assert.equal(main("ISECRATED WRAPS").reliable, false);
  assert.equal(
    main("OVERWHELMIN Pin Pinned item").offers[0].name,
    "Overwhelming Blink",
  );
  assert.equal(
    main("SCEPTER OF DIVINITY").offers[0].name,
    "Eul's Scepter of Divinity",
  );
  // Boots of Speed, Travel and Bearing all fit.
  assert.equal(main("BOOTS OF").reliable, false);
  assert.equal(main("+ 12% Magic Resistance").reliable, false);
});

const full = () => read(["Vanguard", "Yasha", "Platemail"]);
const hidden = (...a) => read(["Vanguard", "", "Platemail"], ...a);
const rolling = () => {
  const m = new BoardMemory();
  m.step(full(), 0, 4000);
  m.step(full(), 500, 4000);
  return m;
};
test("a covered card comes back once the shop was read twice", () => {
  const r = rolling().step(hidden([], ["1,500", "", "1,700"]), 1000, 4000);
  assert.ok(r.reliable && !r.hidden);
  assert.deepEqual(names(r), names(full()));
  // Tooltips that never leave the whole shop in view still add up.
  const m = new BoardMemory();
  const left = () => read(["", "Yasha", "Platemail"]);
  for (const [i, f] of [left, left, hidden].entries()) {
    const seen = m.step(f(), i * 500, 4000);
    assert.ok(!seen.reliable);
  }
  assert.ok(m.step(hidden(), 1500, 4000).reliable);
});
test("nothing is remembered once the shop may have changed", () => {
  const cases = {
    "read once": [new BoardMemory(), hidden(), 1000, 4000],
    "gold fell": [rolling(), hidden(), 1000, 2400],
    "long gap": [rolling(), hidden(), 9000, 4000],
    "other total": [
      rolling(),
      hidden([], ["1,500", "900", "1,700"]),
      1000,
      4000,
    ],
    "other cards": [rolling(), read(["Mekansm", "", "Platemail"]), 1000, 4000],
  };
  for (const [why, [m, r, at, gold]] of Object.entries(cases))
    assert.ok(!m.step(r, at, gold).reliable, why);
});

// A part in the third column with an augment, spaced as on the real cards.
const at = (text, left, y) => {
  let x = left;
  return text.split(" ").map((t) => {
    const b = box(t, x + t.length * 2.3, y);
    x += (t.length + 1) * 4.6;
    return b;
  });
};
function part(price, header, rows, badge, penalty) {
  const y = 173,
    end = y + 42 + Math.max(2, rows.length) * 8 + 6;
  return recognize(
    shop(
      ["Phase Boots", "Pavise", "Vanguard"],
      [
        ...at("VITALITY BOOSTER", 785, y),
        box(price, 826, y + 11),
        ...at(header, 750, y + 29),
        ...rows.flatMap((r, i) => at(r, 750, y + 42 + i * 8)),
        box(badge, 815, end),
        ...(penalty ? at(penalty, 750, end + 16) : []),
      ],
    ),
    catalog,
    "Spirit Breaker",
  );
}
const booster = (...a) =>
  part(...a).offers.find((o) => o.name === "Vitality Booster").effect;
test("a bonus may run over two lines and have more than two values", () => {
  assert.equal(
    booster(
      "2,200",
      "OLD PEBBLE",
      ["ARMOR PER GROWTH: +1", "MOVEMENT SPEED PER", "GROWTH: +4"],
      "LEGENDARY",
    ),
    "Old Pebble · Armor per growth +1 / Movement speed per growth +4",
  );
  assert.equal(
    booster(
      "1,250",
      "CHARGE OF DARKNESS",
      ["COOLDOWN: -8%", "MANA COST: -4%", "CHARGE BONUS SPEED:", "+100"],
      "COMMON",
      "SHOP ITEM COST: +2%",
    ),
    "Charge of Darkness · Cooldown -8% / Mana cost -4% / Charge bonus speed +100 / Shop item cost +2%",
  );
});
test("a misread ability name still finds its augment", () => {
  const name = (s) =>
    booster("1,250", s, ["CHARGE BONUS SPEED: +100"], "COMMON");
  assert.match(name("CHARGE OF DAROIESS"), /^Charge of Darkness · /);
  assert.equal(name("CHAIN OF COMMAND"), undefined);
});
test("an augment that wasn't read is reported", () => {
  const missing = ["Vitality Booster: couldn’t read all of its bonus."];
  const speed = ["CHARGE BONUS SPEED:"];
  assert.deepEqual(
    part("1,250", "CHARGE OF DARKNESS", speed, "COMMON").unread,
    missing,
  );
  assert.deepEqual(part("1,250", "XQ", [], "ZZ").unread, missing);
  // 3% more than the plain 1,000 is a shop cost penalty, not an augment.
  assert.equal(part("1,030", "XQ", [], "ZZ").unread, undefined);
});
test("a bonus read once is kept when the cursor covers part of it", () => {
  const rows = ["COOLDOWN: -8%", "MANA COST: -4%"];
  const card = (r) => part("1,250", "CHARGE OF DARKNESS", r, "COMMON");
  const effect = (r) => r.offers.find((o) => o.price === 1250).effect;
  const m = new BoardMemory();
  m.step(card(rows), 0, 4000);
  const r = m.step(card(["COOLDOWN: -8%", "MANA COST:"]), 500, 4000);
  assert.match(effect(r), /Cooldown -8% \/ Mana cost -4%/);
  assert.equal(r.unread, undefined);
  // Another value means another augment.
  const other = m.step(card(["COOLDOWN: -12%"]), 1000, 4000);
  assert.match(effect(other), /Cooldown -12%$/);
});

function log(all = true) {
  const notes = [],
    updates = [];
  const l = new DecisionLog(
    {
      note: async (n) => notes.push(n),
      update: async (x) => updates.push(structuredClone(x)),
    },
    all,
  );
  l.scanned(7, 1);
  l.has(7, { gold: 4000, gear: ["a"], lives: 1 }, 0);
  return { l, notes, updates, done: () => new Promise((r) => setTimeout(r)) };
}
test("a shop is saved with its advice and the purchase", async () => {
  const { l, notes, updates, done } = log();
  l.seen(offersPanel(full(), "read"), 1000);
  l.advised({ title: "Buy Yasha" });
  l.advised({ title: "Buy Yasha" });
  l.has(7, { gold: 2400, gear: ["a", "yasha"], lives: 1 }, 5000);
  l.left(6000);
  // The feed can be late, but a fight afterwards is not part of the shop.
  l.has(7, { gold: 2300 }, 8000);
  l.has(7, { gold: 2500 }, 60000);
  await done();
  assert.equal(notes.length, 1);
  assert.deepEqual(
    [notes[0].kind, notes[0].status, notes[0].session, notes[0].frame],
    ["shop", "read", 7, 1],
  );
  assert.equal(updates.filter((x) => x.advice).length, 1);
  const outcome = updates.at(-1).outcome;
  assert.deepEqual(outcome[0].gold, [4000, 2400]);
  assert.deepEqual(outcome[0].gear, [["a"], ["a", "yasha"]]);
  assert.equal(outcome.length, 2);
});
test("an NPC choice keeps the last frame with the panel open", async () => {
  const { l, notes, updates, done } = log();
  const board = { npc: "Tubby", reliable: true, choices: [{ name: "Grow" }] };
  l.seen(npcPanel(board), 1000);
  l.scanned(7, 2);
  l.still();
  l.scanned(7, 3);
  l.left(2000);
  await done();
  assert.equal(notes[0].kind, "npc");
  assert.deepEqual(updates, [{ id: 1, frame: 2 }]);
});
test("unread screens are saved with the reason, a few times at most", async () => {
  const { l, notes, done } = log(false);
  l.seen(offersPanel(full(), "read"), 0);
  for (let t = 0; t < 60000; t += 1000)
    l.seen(offersPanel(hidden(), "unread", "Covered."), t);
  await done();
  assert.equal(notes.length, 3, "only problems when the training log is off");
  assert.equal(notes[0].reason, "Covered.");
});
test("gold spent with nothing on screen is reported as a missed shop", async () => {
  const { l, notes, done } = log();
  l.has(7, { gold: 4100 }, 1000);
  l.has(7, { gold: 1100 }, 2000);
  await done();
  assert.equal(notes.length, 1);
  assert.match(notes[0].reason, /from 4100 to 1100/);
});
test("a new match starts from scratch and errors stay quiet", async () => {
  const { l, notes, done } = log();
  l.has(8, { gold: 9000 }, 500);
  l.scanned(8, 5);
  l.scanned(9, 6);
  l.has(9, { gold: 600 }, 1000);
  await done();
  assert.equal(notes.length, 0);
  const broken = new DecisionLog({
    note: () => Promise.reject(Error("disk")),
    update: () => Promise.reject(Error("disk")),
  });
  broken.scanned(1, 1);
  broken.seen(offersPanel(full(), "read"), 0);
  broken.advised({ title: "x" });
  broken.left(10);
  await done();
});
test("a shop nothing recognized is told apart from other screens", () => {
  assert.ok(looksLikeShop(shop(["", "", ""]).words));
  assert.ok(!looksLikeShop([{ text: "TOTAL" }, { text: "DAMAGE" }]));
});
