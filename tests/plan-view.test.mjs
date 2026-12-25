import test from "node:test";
import assert from "node:assert/strict";
import {
  plainBank,
  plainNote,
  plainReason,
  PlanProgress,
  planTitle,
} from "../src/plan-view.ts";
import { nextHeroes } from "../src/hero-facts.ts";
import { suggestions, surprise } from "../src/next-hero.ts";

const buy = (name, cost = 100) => ({ kind: "buy", name, cost });
const life = "midway/item/dark_carnival_life_pickup";
const step = (id, cost) => ({ id, name: id, cost });

test("The plan's shape fits in one line", () => {
  const free = { kind: "reroll", name: "Reroll for free" };
  const title = (steps, more = {}, bought) =>
    planTitle({ headline: "Save for Pipe", steps, ...more }, bought);
  assert.equal(
    title([buy("A"), buy("B"), free]),
    "Two buys, then a free reroll",
  );
  assert.equal(
    title([buy("B"), free], {}, 1),
    "One more buy, then a free reroll",
  );
  assert.equal(
    title([buy("A"), { ...free, cost: 190 }]),
    "One buy, then reroll for 190",
  );
  assert.equal(
    title([buy("A")], { bank: "Bank 725 toward Pipe (3,868)." }),
    "One buy, then save",
  );
  assert.equal(
    title([{ kind: "pin", name: "Pin Pipe" }, buy("A")]),
    "Pin first, then one buy",
  );
  assert.equal(title([free]), "Save for Pipe", "no buys keep the headline");
  assert.equal(
    title([buy("A")], { headline: "Likely: Buy A", doubt: "Covered" }),
    "Likely: Buy A",
  );
});

test("Planner notes read as plain sentences", () => {
  assert.deepEqual(
    plainNote(
      "Augment Amplifier · 1,485 gold. Strength -9. Only a penalty is confirmed. Check the full card.",
    ),
    {
      title: "Check the Augment Amplifier card",
      text: "I could only read the downside: Strength -9.",
    },
  );
  assert.deepEqual(plainNote("Protect the Fragile Egg."), {
    title: "Protect the Fragile Egg",
  });
  assert.equal(plainReason("Fills a gap."), "Fills a gap.");
  assert.doesNotMatch(
    plainReason("Armor -2. Only a penalty is confirmed. Check the full card."),
    /confirmed/,
  );
  assert.equal(
    plainBank("Bank 725 toward Pipe (3,868)."),
    "Save the last 725 for Pipe (3,868).",
  );
});

test("Steps tick themselves off, and a reroll or a new shop starts over", () => {
  const p = new PlanProgress();
  const board = ["a", "b", "c", "d"];
  const plan = [step("a", 500), step("b", 175)];
  assert.deepEqual(p.step({ board, plan, gone: ["boots"] }), []);
  // The offers blink out while the screen is read again.
  p.step({ board, gone: ["boots", "a"] });
  const names = () => p.bought.map((b) => b.name);
  assert.deepEqual(names(), ["a"]);
  p.step({ board: ["b", "c", "d"], plan: [step("b")], gone: ["boots", "a"] });
  assert.deepEqual(names(), ["a"]);
  assert.equal(p.visit, 1);
  p.step({ board: ["b", "c", "d"], plan: [], gone: ["boots", "a", "b"] });
  assert.deepEqual(names(), ["a", "b"]);
  p.step({ board: ["w", "x", "y"], plan: [step("w")], gone: ["a", "b"] });
  assert.deepEqual(names(), []);
  assert.equal(p.visit, 2);
  p.step({ gone: ["a", "b"] });
  p.step({ board: ["w", "x", "y"], plan: [step("w")], gone: ["a", "b"] });
  assert.equal(p.visit, 3);
});

test("Something bought outside the plan, or taken back, is not ticked", () => {
  const p = new PlanProgress();
  p.step({ board: ["a", "b", "c"], plan: [step("a")], gone: [] });
  assert.deepEqual(p.step({ board: ["a", "c"], gone: ["b"] }), []);
  assert.equal(p.step({ board: ["c"], gone: ["b", "a"] }).length, 1);
  assert.deepEqual(
    p.step({ board: ["a", "b", "c"], plan: [step("a")], gone: [] }),
    [],
  );
});

test("Bought lives add up, a corrected count does not", () => {
  const p = new PlanProgress();
  const board = [life, "a", "b"];
  const plan = (n) => [{ ...step(life, 680 * n), life: n }];
  p.step({ board, plan: plan(2), gone: [], lives: 0, gold: 2000 });
  assert.deepEqual(
    p.step({ board, plan: plan(1), gone: [], lives: 1, gold: 2000 }),
    [],
    "nothing was paid",
  );
  p.step({ board, plan: plan(2), gone: [], lives: 1, gold: 1320 });
  p.step({ board, plan: plan(1), gone: [], lives: 2, gold: 1320 });
  assert.deepEqual(p.bought, [
    { id: life, name: "Extra life", cost: 680, life: 1 },
  ]);
  p.step({ board, plan: [], gone: [], lives: 3, gold: 640 });
  assert.equal(p.bought[0].name, "2 extra lives");
  assert.equal(p.bought[0].cost, 1360);
});

test("The next hero is the unfinished one that public runs win with most", () => {
  const row = (hero, wins, losses) => ({ hero, opener: "Net", wins, losses });
  const book = {
    cohorts: [row("Axe", 180, 120), row("Kez", 100, 200), row("Lina", 9, 1)],
  };
  const heroes = ["Lina", "Kez", "Axe"];
  const names = (won) =>
    nextHeroes(book, heroes, (n) => won.includes(n)).map((h) => h.name);
  assert.deepEqual(names([]), ["Axe", "Kez", "Lina"]);
  assert.deepEqual(names(["Axe"]), ["Kez", "Lina"]);
  assert.deepEqual(names(heroes), ["Axe", "Kez", "Lina"], "all done");
  assert.equal(
    nextHeroes(book, heroes, () => false)[2].rate,
    undefined,
    "ten runs say nothing",
  );
});

test("Suggestions follow the heroes this player wins with", () => {
  const row = (hero, wins) => ({
    hero,
    opener: "Net",
    wins,
    losses: 1000 - wins,
  });
  const book = {
    cohorts: [
      row("Oracle", 460),
      row("Timbersaw", 370),
      row("Dawnbreaker", 365),
      row("Lina", 310),
    ],
  };
  const heroes = [
    "Oracle",
    "Timbersaw",
    "Dawnbreaker",
    "Lina",
    "Axe",
    "Mars",
    "Kunkka",
  ];
  const names = (won, runs) =>
    suggestions(book, heroes, (n) => won.includes(n), runs).map((r) => r.name);
  assert.equal(names([])[0], "Oracle", "nothing known yet");
  assert.equal(names(["Axe"])[0], "Oracle", "one win says little");
  const tanks = ["Axe", "Mars", "Kunkka"];
  assert.equal(names(tanks)[0], "Timbersaw");
  const lost = { hero: "Dawnbreaker", outcome: "Loss" };
  const rows = suggestions(book, heroes, (n) => tanks.includes(n), [lost]);
  assert.equal(
    rows.find((r) => r.name === "Timbersaw").why,
    "You’ve won with Axe, Mars and Kunkka, and Timbersaw is another front-liner. Public runs win 37% of the time.",
  );
  assert.match(
    rows.find((r) => r.name === "Dawnbreaker").why,
    /^You’ve tried Dawnbreaker once and still need the win\./,
  );
});

test("The suggested hero changes between visits", () => {
  const rows = [..."ABCDEFGHIJKLMN"].map((name) => ({ name }));
  assert.equal(
    surprise(rows, undefined, [], () => 0),
    "A",
  );
  const seen = [];
  for (let i = 0; i < 200; i++) {
    const name = surprise(rows, "B", seen);
    assert(!seen.slice(0, 6).includes(name), "no repeat for six visits");
    assert.notEqual(name, "B", "not the hero just played");
    assert(name <= "L", "only the better heroes");
    seen.unshift(name);
  }
  assert.equal(new Set(seen).size, 11, "every good hero gets a turn");
  assert.equal(surprise([{ name: "A" }], "A", ["A"]), "A", "the last one left");
  assert.equal(surprise([], undefined, []), undefined);
});
