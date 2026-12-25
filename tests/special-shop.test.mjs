import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recognize } from "../src/vision.ts";
import { eid, specials } from "../src/context.ts";
import { isSpecialOffer } from "../src/special-shop.ts";
import { plan } from "../src/shop.ts";
import { useOffers } from "../src/autofill.ts";
import { fresh, record, restoreDraft } from "../src/run.ts";
import { deferExtraTools } from "../src/shop-layout.ts";

const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const catalog = [...entries, ...specials(entries)];
const library = new Map(catalog.map((e) => [eid(e), e]));
const paid = (key, cost = 487, effect) => ({
  entry: library.get("midway/upgrade/" + key),
  cost,
  effect,
});
const host = entries.find((e) => e.name === "Butterfly" && e.kind === "item");
const hero = "Hoodwink";
const socket = {
  host: eid(host),
  core: "Seed Repeater +12%",
  useful: 2,
  total: 2,
  open: true,
  curse: "none",
  upgradable: true,
  charge: false,
};
const inspect = (offers, patch = {}) =>
  plan({
    hero,
    catalog,
    gold: 3000,
    lives: 1,
    owned: [host],
    offers,
    round: "shop",
    socket,
    ...patch,
  });
const box = (text, x, y, h = 6) => ({
  text,
  x: x - text.length * 2,
  y: y - h / 2,
  w: text.length * 4,
  h,
});
// Same card rows as the 30:14 shop, including crossed-out and sale prices.
function read(extra, prices = []) {
  return recognize(
    {
      width: 1460,
      height: 611,
      preview: "",
      prices,
      words: [
        box("FALCON BLADE", 473, 75),
        box("YASHA", 644, 75),
        box("DESOLATOR", 815, 75),
        box("TOTAL:", 448, 147),
        box("2,575", 483, 147),
        box("TOTAL:", 620, 147),
        box("2,000", 653, 147),
        box("TOTAL:", 790, 147),
        box("4,272", 824, 147),
        box("AUGMENTS", 983, 74),
        box("LIMITED TIME OFFER", 988, 169),
        ...extra,
      ],
    },
    entries,
    hero,
  );
}
function promo(name, price = "487") {
  return [
    box("AUGMENT", 975, 197),
    box(name, 1020, 197),
    box("625", 966, 221, 5),
    box("v", 978, 221, 5),
    box(price, 992, 221),
  ];
}
test("limited tools use the discounted quote and a non-pinnable upgrade ID", () => {
  for (const title of [
    "Cleanser",
    "Duplicator",
    "Upgrader",
    "Extractor",
    "Amplifier",
  ]) {
    const key =
      title === "Amplifier" ? "support_all" : "tool_" + title.toLowerCase();
    const r = read(promo(title));
    assert.equal(r.reliable, true);
    const o = r.offers.find((o) => o.id === "midway/upgrade/" + key);
    assert.equal(o.name, "Augment " + title);
    assert.equal(o.price, 487);
    assert.equal(o.pinnable, false);
    assert(isSpecialOffer(library.get(o.id)));
    assert(!r.offers.some((o) => o.id.includes("socket_tool")));
  }
  for (const r of [
    read(promo("Cleanser", "48?")),
    read(promo("Cleanser"), [box("421", 992, 221)]),
  ]) {
    assert(!r.offers.some((o) => o.id.endsWith("tool_cleanser")));
    assert.match(r.other.join(" "), /check price/);
  }
  const offers = Array.from({ length: 12 }, (_, i) => ({
    id: "midway/item/" + i,
  }));
  offers.unshift({
    id: "midway/upgrade/tool_cleanser",
    name: "Augment Cleanser",
    price: 487,
  });
  assert.deepEqual(deferExtraTools(offers), []);
  assert.equal(offers.length, 13);
  assert.equal(offers[0].price, 487);
  assert.equal(offers[12].id, "midway/item/11");
  const regular = entries
    .filter(
      (e) =>
        e.kind === "item" &&
        e.collection === "midway" &&
        e.category === "Component",
    )
    .slice(0, 12);
  assert.equal(regular.length, 12);
  const cards = [
    ...regular.map((entry) => ({ entry, cost: 6000 })),
    paid("tool_cleanser"),
    paid("tool_upgrader"),
    paid("support_all"),
  ];
  const readout = useOffers(fresh(hero), {
    round: "shop",
    offers: cards.map((o) => ({ id: eid(o.entry), price: o.cost })),
  });
  assert.equal(readout.items.length, 15);
  assert.equal(
    restoreDraft(JSON.stringify(readout), hero, library).items.length,
    15,
  );
  assert.equal(inspect(cards).ranked.length, 15);
  assert.throws(() => inspect([...cards, paid("tool_duplicator")]), /16 shop/);
});

test("Cleanser requires an inspected attached penalty and goes into reserve on purchase", () => {
  const tool = paid("tool_cleanser");
  const attached = { ...socket, curse: "attached", open: false };
  for (const patch of [
    { socket: undefined },
    { socket },
    { socket: { ...socket, curse: "unknown" } },
    { socket: attached, positions: { 6: socket.host } },
    { socket: attached, gold: 486 },
    { socket: attached, goldKnown: false },
  ])
    assert.equal(inspect([tool], patch).picks.length, 0);
  const danger = inspect([tool], { socket: { ...socket, curse: "full" } });
  assert.equal(danger.picks.length, 0);
  assert.match(danger.ranked[0].reasons.join(" "), /destroy/);
  const r = inspect([tool], { socket: attached, gold: 658 });
  assert.equal(r.remaining, 171);
  assert.equal(r.picks[0].pinnable, false);
  assert.match(r.picks[0].reasons.join(" "), /Seed Repeater.*Butterfly/);
  const draft = useOffers(
    { ...fresh(hero), gold: "658", gear: [socket.host] },
    read(promo("Cleanser")),
  );
  const next = record(draft, eid(tool.entry), library);
  assert.equal(next.gold, "171");
  assert.deepEqual(next.tools, [eid(tool.entry)]);
  assert.deepEqual(next.gear, draft.gear);
  assert.deepEqual(next.augments, draft.augments);
  assert.deepEqual(
    restoreDraft(JSON.stringify(next), hero, library).tools,
    next.tools,
  );
});

test("selecting a copy, upgrading in place, and extracting do not compete for the same socket", () => {
  const duplicate = paid("tool_duplicator"),
    upgrade = paid("tool_upgrader"),
    extract = paid("tool_extractor");
  assert.equal(inspect([duplicate, upgrade, extract]).picks.length, 1);
  assert.equal(inspect([duplicate]).picks.length, 1);
  assert.equal(
    inspect([upgrade], { socket: { ...socket, open: false } }).picks.length,
    1,
  );
  assert.equal(inspect([extract]).picks.length, 0);
  assert.equal(
    inspect([upgrade], { socket: { ...socket, upgradable: false } }).picks
      .length,
    0,
  );
  for (const change of [
    { open: false },
    { core: "" },
    { useful: 0 },
    { curse: "unknown" },
    { curse: "attached" },
  ])
    assert.equal(
      inspect([duplicate], { socket: { ...socket, ...change } }).picks.length,
      0,
    );
  assert.equal(
    inspect([duplicate], { context: { fullSockets: [socket.host] } }).picks
      .length,
    0,
  );
});

test("Amplifier needs multiple useful same-item rolls, a known tier and room", () => {
  const r = read([
    box("AUGMENT AMPLIFIER", 962, 96),
    box("Affix bonus: +25%", 974, 110),
    box("1,584", 982, 148),
  ]);
  const offer = r.offers.find((o) => o.id.endsWith("/support_all"));
  assert.equal(offer.price, 1584);
  assert.equal(offer.effect, "Affix bonus +25%");
  assert.equal(offer.pinnable, false);
  const amp = paid("support_all", offer.price, offer.effect);
  assert.equal(inspect([amp]).picks.length, 1);
  for (const effect of [
    undefined,
    "Affix bonus +20%",
    "Affix bonus +25% / Agility -12",
    "Damage +25%",
  ])
    assert.equal(inspect([{ ...amp, effect }]).picks.length, 0);
  for (const change of [
    { open: false },
    { useful: 1 },
    { total: 1 },
    { curse: "attached" },
  ])
    assert.equal(
      inspect([amp], { socket: { ...socket, ...change } }).picks.length,
      0,
    );
  const extra = read([
    box("AUGMENT AMPLIFIER", 962, 96),
    box("Affix bonus: +25%", 974, 110),
    box("1,584", 982, 164),
  ]);
  assert.equal(
    extra.offers.find((o) => o.id.endsWith("/support_all")).effect,
    undefined,
  );
});
