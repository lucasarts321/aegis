import test from "node:test";
import assert from "node:assert/strict";
import { matchBuilds } from "../src/patterns.ts";
import {
  examples,
  newBuild,
  validateBuild,
  normalizeLink,
  openDotaId,
  validateLibrary,
} from "../src/community.ts";
import { plan } from "../src/shop.ts";
import { eid, specials, cleanContext } from "../src/context.ts";
import { readFileSync } from "node:fs";
const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(readFileSync("reference/" + collection + "/catalog.json")).map(
    (e) => ({ ...e, collection }),
  ),
);
catalog.push(...specials(catalog));
const get = (n) => catalog.find((e) => e.name === n);
const open = get("Seed Repeater");
const board = {
  catalog,
  hero: "Hoodwink",
  gold: 1000,
  lives: 1,
  livesKnown: true,
  owned: [open],
  round: "shop",
  builds: examples,
  context: { difficulty: 5, stage: "wave" },
};
const at = (names, extra = {}) =>
  plan({
    ...board,
    offers: names.map((name) => ({ entry: get(name), cost: 800 })),
    ...extra,
  });
const again = { ...examples[0], url: "https://example.org/report/3" };
const equipped = [
  "Daedalus",
  "Butterfly",
  "Watcher's Gaze",
  "Dragon Lance",
  "Power Treads",
  "Mage Slayer",
].map(get);
test("Canonical report links resolve the two reviewed examples locally and strip tracking only", () => {
  assert.deepEqual(validateLibrary(examples, catalog), examples);
  const url =
    examples[0].url.replace("/en/", "/ru/").slice(0, -1) +
    "?utm_campaign=test#items";
  const b = newBuild(url);
  assert.deepEqual(b, examples[0]);
  b.items.pop();
  assert.equal(examples[0].items.length, 6);
  assert.equal(
    normalizeLink("https://site.org/guide?utm_medium=a&game=2#3"),
    "https://site.org/guide?game=2#3",
  );
  assert.throws(() => validateLibrary([...examples, { ...b, url }], catalog));
  for (const u of [
    "javascript:alert(1)",
    "https://127.0.0.1",
    "https://user@host.com/",
    "https://[::1]",
    "https://localhost",
    "https://foo.local",
    "https://site.org:4433/",
    "file:///tmp/foo",
    "http://host.org",
    "https://example.org/" + "a".repeat(2050),
  ])
    assert.throws(() => normalizeLink(u));
});
test("An aggregate or incomplete link is a bookmark and never an individual run", () => {
  const blank = newBuild("https://site.org/mygame/");
  assert.equal(
    validateBuild({ ...blank, enabled: true }, catalog).enabled,
    false,
  );
  for (const href of [
    "https://midwaystats.com/hero/hoodwink",
    "https://statsdota.com/en/events/balagan-bezumiya/hoodwink",
  ]) {
    const guide = newBuild(href, catalog);
    assert.equal(guide.hero, "Hoodwink");
    assert.equal(
      validateBuild({ ...again, url: guide.url }, catalog).enabled,
      false,
    );
  }
  for (const patch of [
    { hero: "wrong" },
    { difficulty: -1 },
    { difficulty: 1.5 },
    { items: ["invented"] },
    { statsOn: ["Glimmer Cape"] },
    { seconds: 0 },
    { damage: NaN },
    { damage: 1 },
    { boss: 5 },
    { notes: "x".repeat(601) },
    { items: ["Ballista", "Ballista"] },
  ])
    assert.throws(() => validateBuild({ ...again, ...patch }, catalog));
  assert.equal(
    validateBuild(
      { ...again, damage: null, boss: null, finalBoss: null },
      catalog,
    ).enabled,
    true,
  );
});
test("A single public match is counted once even with links from multiple services", () => {
  const urls = [
    "https://www.opendota.com/matches/9153891159/overview",
    "https://dotabuff.com/matches/9153891159?foo=1",
  ];
  const builds = urls.map((url) => ({ ...again, url }));
  assert.deepEqual(urls.map(openDotaId), ["9153891159", "9153891159"]);
  assert.equal(
    openDotaId("https://opendota.com.example.org/matches/9153891159"),
    undefined,
  );
  assert.equal(
    openDotaId("https://opendota.com/matches/9153891159x"),
    undefined,
  );
  assert.equal(at(["Daedalus"], { builds }).evidence.count, 1);
  assert.deepEqual(at(["Daedalus"], { builds }).evidence.patterns, []);
});
test("A known first souvenir takes precedence over other final souvenirs, across four heroes on the same link", () => {
  const url = "https://www.opendota.com/matches/9158743100";
  const builds = ["Bex & Bogg", "Hoodwink", "Gyrocopter", "Kunkka"].map(
    (hero) =>
      validateBuild(
        {
          ...examples[0],
          url,
          hero,
          opener: "Bandit's Net",
          souvenirs: ["Bandit's Net", "Seed Repeater"],
        },
        catalog,
      ),
  );
  assert.equal(matchBuilds(builds, "Hoodwink", 5, "Seed Repeater").length, 0);
  for (const b of builds)
    assert.deepEqual(matchBuilds(builds, b.hero, 5, "Bandit's Net"), [b]);
});

test("Matching requires enabled hero, difficulty and a known first souvenir", () => {
  for (const different of [
    { context: { community: false } },
    { hero: "Mars" },
    { owned: [] },
    { owned: [open, get("Bandit's Net")] },
    { context: { difficulty: 4 } },
    { builds: examples.map((b) => ({ ...b, enabled: false })) },
  ]) {
    assert.equal(at(["Daedalus"], different).evidence, undefined);
  }
  assert.equal(
    at(["Daedalus"], {
      owned: [open, get("Bandit's Net")],
      context: { opener: eid(open) },
    }).evidence.count,
    2,
  );
  const heroes = catalog.filter(
    (e) => e.collection === "midway" && e.kind === "hero",
  );
  assert.equal(heroes.length, 31);
  for (const e of heroes) {
    const souvenir = catalog.find(
      (s) =>
        s.kind === "souvenir" &&
        (s.hero === e.name || s.pool?.includes(e.name)),
    );
    assert(souvenir, e.name);
    const builds = examples.map((b) =>
      validateBuild(
        { ...b, hero: e.name, souvenirs: [souvenir.name] },
        catalog,
      ),
    );
    assert.equal(matchBuilds(builds, e.name, 5, souvenir.name).length, 2);
  }
});
test("Repeated equipment breaks close ties but damage magnitude, new URLs and individual finishes cannot amplify the bonus", () => {
  const offers = ["Falcon Blade", "Power Treads"];
  // The two offers tie on score. Without a repeated finish, builds change nothing.
  const alone = at(offers, { builds: [] });
  for (const builds of [[examples[0]], [examples[0], examples[0]]])
    assert.deepEqual(
      at(offers, { builds }).ranked.map((r) => [r.entry.name, r.score]),
      alone.ranked.map((r) => [r.entry.name, r.score]),
    );
  const repeated = at(offers);
  assert.equal(repeated.picks[0].entry.name, "Power Treads");
  assert.equal(
    repeated.picks[0].score,
    at(offers, { builds: [...examples, { ...again, damage: 9999999999 }] })
      .picks[0].score,
  );
  assert.equal(
    repeated.picks[0].score -
      at(["Power Treads"], { builds: [] }).picks[0].score,
    5,
  );
  for (const context of [
    { stage: "approach" },
    { stage: "final" },
    { role: "tank" },
    { need: "tank" },
  ]) {
    assert.deepEqual(
      at(offers, { context }).picks.map((p) => p.entry.name),
      at(offers, { context, builds: [] }).picks.map((p) => p.entry.name),
    );
  }
});
test("Match evidence cannot invent gold, sockets, slots, a price, or override zero-life protection", () => {
  assert.equal(
    at(["Black King Bar"], {
      builds: examples.map((b) => ({
        ...b,
        items: ["Black King Bar"],
        statsOn: [],
      })),
    }).picks.length,
    0,
  );
  assert.equal(
    at(["Mjollnir"], { owned: [open, ...equipped] }).picks.length,
    0,
  );
  assert.equal(
    at(["Mjollnir"], { offers: [{ entry: get("Mjollnir"), cost: null }] }).picks
      .length,
    0,
  );
  assert.equal(
    at(["Extra life", "Mjollnir"], { lives: 0, context: { role: "tank" } })
      .picks[0].entry.name,
    "Extra life",
  );
  const result = at([], {
    gold: 1995,
    offers: [
      { entry: get("Butterfly"), cost: 1914 },
      { entry: get("Maelstrom"), cost: 3200 },
    ],
  });
  assert.equal(result.picks[0].entry.name, "Butterfly");
  assert.match(result.evidence.notes.join(" "), /Mjollnir.*1,205/);
  assert.match(at(["Crystalys"]).alerts.join(" "), /socket on Daedalus/);
});
test("Item Base Stats prefers the repeated host unless full. Full sockets survive a reload.", () => {
  const owned = [open, ...equipped];
  assert.match(
    at(["Item Base Stats"], { owned }).picks[0].reasons.join(" "),
    /Check Daedalus/,
  );
  const fullSockets = equipped.slice(0, 2).map(eid);
  const context = cleanContext(
    {
      fullSockets: [...fullSockets, "invalid"],
      difficulty: 4,
      community: false,
    },
    "Hoodwink",
    new Map(catalog.map((e) => [eid(e), e])),
    [],
  );
  assert.deepEqual(context, { fullSockets, difficulty: 4, community: false });
  const other = at(["Item Base Stats"], { owned, context: { fullSockets } });
  assert.doesNotMatch(other.picks[0].reasons.join(" "), /Daedalus|Butterfly/);
  assert.equal(
    at(["Item Base Stats"], {
      owned,
      context: { fullSockets: equipped.map(eid) },
    }).picks.length,
    0,
  );
});
