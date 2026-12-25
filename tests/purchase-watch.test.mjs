import assert from "node:assert/strict";
import test from "node:test";
import { fresh, restoreDraft } from "../src/run.ts";
import { clearAutomaticOffers, syncBuild, useOffers } from "../src/autofill.ts";
import { clearPurchaseWatch } from "../src/purchase-watch.ts";
import { detectComponents } from "../src/components.ts";

const hero = "Hoodwink",
  gear = "midway/item/",
  glove = "dota/item/gloves",
  boots = gear + "boots",
  treads = gear + "power_treads",
  pavise = gear + "pavise",
  soul = "dota/item/soul_booster";
const life = gear + "dark_carnival_life_pickup",
  aug = "midway/upgrade/item_stats",
  tool = "midway/upgrade/tool_cleanser";
const signal = (gold, gear = [], extra = {}) => ({
  active: true,
  hero,
  gold,
  gear,
  ...extra,
});
const offer = (id, name, price, fields = {}) => ({
  id,
  name,
  price,
  confidence: 1,
  ...fields,
});
const parent = "Power Treads";
const cards = [
  offer(pavise, "Pavise", 1250),
  offer(treads, parent, 996),
  offer(soul, "Soul Booster", 3750),
  offer(glove, "Gloves of Haste", 450, { parent, effect: "Attack speed +10" }),
  offer("dota/item/boots_of_elves", "Band of Elvenskin", 546, { parent }),
  offer(aug, "Item Base Stats", 990, {
    effect: "Stat and passive bonuses +50%",
  }),
  offer(tool, "Augment Cleanser", 487, { pinnable: false }),
  offer(life, "Extra life", 680, { pinnable: false }),
];
const shop = (offers = cards, extra = {}) => ({
  offers,
  round: "shop",
  warnings: [],
  reliable: true,
  ...extra,
});
const pin = {
  id: glove,
  parentId: treads,
  parent,
  cost: 450,
  effect: "Attack speed +10",
};
const start = {
  ...fresh(hero),
  gear: [boots],
  gold: "4200",
  pin,
  lives: 0,
  livesKnown: true,
};
const live = (d = start, r = shop()) => useOffers(d, r, true);
const debit = (d, cost, added = []) =>
  syncBuild(
    d,
    signal(+d.gold - cost, [...d.gear, ...added]),
    signal(+d.gold, d.gear),
  );

test("GSI withdraws the completed item, consumed column and pin even through OCR reconfirmation", () => {
  const a = live(),
    waiting = clearAutomaticOffers(a, true, false);
  const after = syncBuild(
    waiting,
    signal(3204, [treads]),
    signal(4200, [boots]),
  );
  const current = live(after);
  for (const id of [glove, treads, "dota/item/boots_of_elves"]) {
    assert(!current.items.includes(id));
    for (const field of ["prices", "effects", "cards"])
      assert(!(id in current[field]));
  }
  assert(current.items.includes(pavise));
  assert.equal(current.pin, undefined);
  assert.deepEqual(current.gear, [treads]);
  assert.equal(current.gold, "3204");
  assert.equal(a.prices[glove], "450");
  assert.deepEqual(a.purchase.hidden, []);
});

test("component purchase withdraws the obsolete parent total until a new quote arrives", () => {
  const a = debit(live(), 450, [glove]);
  assert(!a.items.includes(glove));
  assert(!a.items.includes(treads));
  assert(!live(a).items.includes(treads));
  const next = live(
    a,
    shop(cards.map((o) => (o.id === treads ? { ...o, price: 546 } : o))),
  );
  assert.equal(next.prices[treads], "546");
  assert.equal(next.prices[glove], undefined);
  assert.equal(next.pin, undefined);
  // The 450 debit may precede the item packet by a full OCR pass.
  const pending = debit(live(), 450);
  assert.equal(pending.pin, pin);
  const repriced = live(
    pending,
    shop(cards.map((o) => (o.id === treads ? { ...o, price: 546 } : o))),
  );
  const delayed = debit(repriced, 0, [glove]);
  assert.equal(delayed.prices[treads], "546");
  assert.equal(delayed.pin, undefined);
});

test("a single matching debit only suppresses the loose roll, including after a transient review", () => {
  const after = debit(live(), 990);
  assert(!after.items.includes(aug));
  assert.deepEqual(after.gear, start.gear);
  assert.equal(after.augments, undefined);
  assert.equal(after.gold, "3210");
  assert.equal(after.pin, pin);
  const repeated = live(clearAutomaticOffers(after, true, false));
  assert(!repeated.items.includes(aug));
  const oneChanged = live(
    repeated,
    shop([offer(gear + "cyclone", "Eul’s", 3100), ...cards.slice(1)]),
  );
  assert(!oneChanged.items.includes(aug));
  const reroll = live(
    oneChanged,
    shop([
      offer(gear + "glimmer_cape", "Glimmer Cape", 2200),
      offer(gear + "blink", "Blink", 2500),
      ...cards.slice(2),
    ]),
  );
  assert(reroll.items.includes(aug));
  assert(live(clearPurchaseWatch(after)).items.includes(aug));
});

test("ambiguous spend, purchase of a different item, resale, missing gold and manual drafts never fabricate ownership", () => {
  const duplicate = live(
    start,
    shop([...cards, offer(gear + "cloak", "Cloak", 990)]),
  );
  assert(debit(duplicate, 990).items.includes(aug));
  assert(debit(live(), 990, [pavise]).items.includes(aug));
  assert(debit(live(), -990).items.includes(aug));
  assert(
    syncBuild(
      live(),
      signal(3210, [boots]),
      signal(undefined, [boots]),
    ).items.includes(aug),
  );
  const manual = useOffers(start, shop());
  assert.deepEqual(debit(manual, 990).items, manual.items);
  assert.equal(
    restoreDraft(JSON.stringify(live()), hero, new Map()).purchase,
    undefined,
  );
});

test("repeatable lives wait for a fresh count and stop at three, even for a rapid triple debit", () => {
  const stale = debit(live(), 680);
  assert.equal(stale.lives, 0);
  assert(!live(stale, shop(cards, { lives: 0 })).items.includes(life));
  assert(live(stale, shop(cards, { lives: 1 })).items.includes(life));
  const triple = debit(live(), 2040);
  assert(!triple.items.includes(life));
  assert(!live(triple, shop(cards, { lives: 3 })).items.includes(life));
  const gsi = syncBuild(
    live(),
    signal(3520, [boots], { lives: 1 }),
    signal(4200, [boots], { lives: 0 }),
  );
  assert.equal(gsi.lives, 1);
  assert(gsi.items.includes(life));
});

test("a tool in GSI suppresses its shop alias without claiming a target or a second tool", () => {
  const seen = debit(live(), 0, [gear + "dark_carnival_socket_tool_cleanse"]);
  assert(!seen.items.includes(tool));
  assert.equal(seen.tools, undefined);
  assert.equal(seen.pin, pin);
});

test("only dimmed right-side shop cards are suppressed, even when OCR still reads the name and quote", () => {
  const scan = { width: 1460, height: 611, words: [] };
  const pixels = {
    width: 1460,
    height: 611,
    data: new Uint8ClampedArray(1460 * 611 * 4),
  };
  function title(x, y, value) {
    for (let i = 0; i < 30; i++)
      pixels.data.set(
        [value, value, value, 255],
        4 * (y * pixels.width + x + i),
      );
  }
  const raw = shop(
    [
      { ...cards[5], x: 986, y: 96 },
      { ...cards[6], x: 986, y: 263 },
      { ...cards[0], x: 473, y: 75 },
    ],
    { layout: "panel" },
  );
  const ids = () =>
    detectComponents(scan, raw, pixels, [], hero).offers.map((o) => o.id);
  title(936, 96, 70);
  title(970, 263, 200);
  assert.deepEqual(ids(), [aug, tool, pavise]);
  title(955, 74, 178);
  assert.deepEqual(ids(), [tool, pavise]);
  title(936, 96, 148);
  title(970, 263, 72);
  assert.deepEqual(ids(), [aug, pavise]);
  assert.equal(raw.offers.length, 3);
});
