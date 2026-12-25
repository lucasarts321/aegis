import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { review, ShopLog } from "../src/run-review.ts";
import { shopsFor } from "../src/run-details.ts";

const item = (key) => "dota/item/" + key;
const life = "midway/item/dark_carnival_life_pickup";
const wish = (id, name, cost, score, more) => ({
  id,
  name,
  cost,
  score,
  ...more,
});
const atos = wish(item("rod_of_atos"), "Rod of Atos", 2000, 80);
const bracer = wish(item("bracer"), "Bracer", 500, 30, { why: "Weak fit." });
const cloak = wish(item("cloak"), "Cloak", 900, 74);
const heart = wish(life, "Extra life", 680, 92);
const filler = ["gloves", "circlet", "branches", "robe"].map((k) =>
  wish(item(k), k, 300, 20),
);
const other = [
  "ogre_axe",
  "broadsword",
  "claymore",
  "javelin",
  "platemail",
].map((k) => wish(item(k), k, 1000, 20));
const shop = (offers, advice, unsure = false) => ({
  unsure,
  offers,
  cards: offers.map(({ id, name, cost }) => ({ id, name, price: cost })),
  advice: { buys: [], ...advice },
});
/** Plays moments given in seconds and returns the log. */
function play(...moments) {
  const log = new ShopLog();
  let now = { gear: [], souvenirs: [], lives: 1 };
  let last = 0;
  for (const { t, ...change } of moments) {
    // The shop is out of view between two visits.
    if (t - last > 60)
      log.step({ ...now, shop: undefined, at: last * 1000 + 1 });
    last = t;
    now = { ...now, shop: undefined, ...change };
    log.step({ ...now, at: t * 1000 });
  }
  return log.boards;
}
const cards = [atos, bracer, cloak, heart, ...filler];
const next = (t, gold = 3000) => ({ t, gold, shop: shop(other, {}) });

test("A card that returns in the next shop was pinned, one that survives a reroll may not be", () => {
  const log = new ShopLog();
  const at = (t, gold, offers) =>
    log.step({
      at: t * 1000,
      gold,
      gear: [],
      souvenirs: [],
      lives: 1,
      ...(offers ? { shop: shop(offers, {}) } : {}),
    });
  at(0, 1000, cards);
  assert.deepEqual(log.kept, []);
  at(20, 900, [atos, ...other]);
  assert.deepEqual(log.kept, [], "after a reroll");
  at(30, 900);
  at(200, 3000, [atos, heart, cloak].concat(filler.slice(0, 1)));
  assert.ok(log.kept.includes(atos.id));
  assert.ok(!log.kept.includes(heart.id), "a life is always for sale");
  at(210, 3000);
  at(400, 5000, [{ ...atos, cost: 2100 }, ...other]);
  assert.ok(!log.kept.includes(atos.id), "a new price is a new card");
});

test("A weaker buy in place of the planned one is the call that mattered", () => {
  const boards = play(
    { t: 0, gold: 1000, shop: shop(cards, { buys: [cloak] }) },
    { t: 9, gold: 500, gear: [bracer.id], shop: shop(cards, {}) },
    next(200),
  );
  const { calls, followed, judged } = review(boards);
  assert.deepEqual([followed, judged, calls.length], [0, 1, 1]);
  assert.equal(calls[0].advised, "Buy Cloak (900)");
  assert.equal(calls[0].did, "Bought Bracer (500)");
  assert.match(calls[0].next, /^Buy Cloak first\. .* 400 gold short\.$/);
});

test("Following the plan, or a choice of equal worth, is not a call", () => {
  const plan = play(
    { t: 0, gold: 1000, shop: shop(cards, { buys: [cloak] }) },
    { t: 9, gold: 100, gear: [cloak.id], shop: shop(cards, {}) },
  );
  assert.deepEqual(review(plan).calls, []);
  assert.equal(review(plan).followed, 1);
  const even = play(
    { t: 0, gold: 2000, shop: shop(cards, { buys: [cloak] }) },
    { t: 9, gold: 0, gear: [atos.id], shop: shop(cards, {}) },
  );
  assert.deepEqual(review(even).calls, []);
});

test("Leaving without the planned life at zero lives comes first", () => {
  const boards = play(
    { t: 0, gold: 1000, lives: 0, shop: shop(cards, { buys: [heart] }) },
    { t: 5, gold: 1000, lives: 0 },
    { t: 100, gold: 1000, shop: shop(other, { buys: [other[0]] }) },
  );
  const [call] = review(boards).calls;
  assert.equal(call.did, "Left with 1,000 gold unspent");
  assert.match(call.next, /no extra lives/);
});

test("Buying what an earlier shop said to save for follows the plan", () => {
  const goal = { id: atos.id, name: atos.name, cost: atos.cost };
  const boards = play(
    { t: 0, gold: 900, shop: shop(cards, { goal }) },
    { t: 100, gold: 2500, shop: shop(cards, { buys: [cloak] }) },
    { t: 110, gold: 500, gear: [atos.id], shop: shop(cards, {}) },
  );
  assert.equal(boards[1].buys[0].as, "plan");
});

test("Spending savings is a call, but never in the last shop", () => {
  const goal = { id: atos.id, name: atos.name, cost: atos.cost };
  const spend = [
    { t: 0, gold: 900, shop: shop(cards, { goal }) },
    { t: 9, gold: 400, gear: [bracer.id], shop: shop(cards, { goal }) },
  ];
  const [call] = review(play(...spend, next(200))).calls;
  assert.equal(call.advised, "Save for Rod of Atos (2,000)");
  assert.match(call.next, /never got it/);
  assert.deepEqual(review(play(...spend)).calls, []);
});

test("Purchases that can't be judged fairly are only counted", () => {
  const boards = play(
    // Before anyone could have read the plan.
    { t: 0, gold: 3000, shop: shop(cards, { buys: [cloak] }) },
    { t: 1, gold: 2500, gear: [bracer.id], shop: shop(cards, {}) },
    // A card Aegis never read, then gold with no known use.
    { t: 20, gold: 2100, gear: [bracer.id, item("aeon_disk")] },
    { t: 30, gold: 1877, gear: [bracer.id, item("aeon_disk")] },
  );
  assert.deepEqual(
    boards[0].buys.map((b) => b.as),
    ["early", "unseen", "unknown"],
  );
  const result = review(boards);
  assert.deepEqual([result.judged, result.skipped], [0, 3]);
});

test("A life bought without a known life count is never called a mistake", () => {
  const boards = play(
    {
      t: 0,
      gold: 1000,
      lives: undefined,
      shop: shop(cards, { buys: [cloak] }),
    },
    { t: 9, gold: 320, lives: undefined, shop: shop(cards, {}) },
    next(200),
  );
  assert.equal(boards[0].buys[0].id, life);
  assert.equal(boards[0].buys[0].as, "unseen");
});

test("The inventory may follow the gold, and late gold names no new buy", () => {
  const boards = play(
    { t: 0, gold: 1000, shop: shop(cards, { buys: [cloak] }) },
    { t: 9, gold: 77 },
    { t: 10, gold: 77, gear: [cloak.id] },
    { t: 40, gold: 900, gear: [cloak.id] },
  );
  assert.deepEqual(
    boards[0].buys.map((b) => [b.name, b.cost, b.as]),
    [["Cloak", 923, "plan"]],
  );
  assert.equal(boards[0].left, 77, "gold earned later isn't left unspent");
});

test("New offers are a reroll. A tooltip over the cards is not", () => {
  const boards = play(
    { t: 0, gold: 1000, shop: shop(cards, { reroll: { cost: 0 } }) },
    { t: 5, gold: 1000, shop: shop(cards.slice(0, 2), {}, true) },
    { t: 8, gold: 1000, shop: shop(cards, { reroll: { cost: 0 } }) },
    { t: 12, gold: 1000, shop: shop(other, {}) },
  );
  assert.deepEqual(
    boards.map((b) => !!b.rerolled),
    [false, true],
  );
  assert.deepEqual(review(boards).calls, []);
});

test("An unused free reroll is one call, however many shops it was in", () => {
  const advice = { reroll: { cost: 0 } };
  const boards = play(
    { t: 0, gold: 900, shop: shop(cards, advice) },
    { t: 200, gold: 2400, shop: shop(other, advice) },
    { t: 400, gold: 1000, shop: shop(cards, advice) },
  );
  const { calls } = review(boards);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].shop, 2);
  assert.match(calls[0].did, /2,400 gold .* 2 more shops\.$/);
});

test("A reconnect keeps both parts of the match, and no other run", () => {
  const part = (session, match, gold, hero = "Axe") => ({
    session,
    match,
    hero,
    at: session,
    boards: [{ at: session, gold, left: 0, buys: [] }],
  });
  const rows = [
    part(9, "7", 2),
    part(3, "7", 1),
    part(5, "8", 3),
    part(6, "7", 4, "Lina"),
  ];
  const run = { matchId: "7", hero: "Axe", session: 9 };
  assert.deepEqual(
    shopsFor(rows, run).map((b) => b.gold),
    [1, 2],
  );
  assert.deepEqual(shopsFor(rows, { hero: "Axe", matchId: "1" }), []);
});

test("The shops of a real won run give a short, readable review", () => {
  // Replayed from a recording. Times count from the start of the run.
  const boards = JSON.parse(readFileSync("tests/run-review.json", "utf8"));
  const result = review(boards);
  assert.equal(result.shops, 11);
  assert(result.followed > 0 && result.followed < result.judged);
  assert(result.calls.length > 0 && result.calls.length <= 3);
  for (const call of result.calls)
    for (const text of [call.advised, call.did, call.next])
      assert.doesNotMatch(text, /undefined|NaN|-\d/);
});
