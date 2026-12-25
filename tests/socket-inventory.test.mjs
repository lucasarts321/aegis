import test from "node:test";
import assert from "node:assert/strict";
import { SocketWatch, socketPlan, inspectionFor } from "../src/sockets.ts";
const gear = ["Butterfly", "Power Treads", "Seed Repeater"].map((name, i) => ({
  name,
  key: name.replace(" ", "_").toLowerCase(),
  kind: i === 2 ? "souvenir" : "item",
  collection: "midway",
  description: i === 2 ? "Chance to trigger Acorn Shot" : "",
}));
const [host, boots, opener] = gear.map((x) => "midway/" + x.kind + "/" + x.key);
const library = new Map([
  [host, gear[0]],
  [boots, gear[1]],
  [opener, gear[2]],
]);
const pos = { 0: host, 1: boots };
const text = {
  slot: -1,
  index: -1,
  tier: "Legendary",
  effect: "Seed Repeater · Acorn Shot chance +12% / Agility -12",
  complete: true,
  curse: "attached",
};
const icon = (slot, colors, redRims = []) => ({
  slot,
  host: pos[slot],
  colors,
  redRims,
  occupied: colors.filter((c) => c !== "empty").length,
  empty: colors.filter((c) => c === "empty").length,
});
const other = icon(1, ["green", "purple", "empty"]);
const frame = (first, more = {}) => ({
  icons: [first, other],
  cards: [],
  ...more,
});
const before = frame(icon(0, ["blue", "empty"]), { pending: text });
const filled = icon(0, ["blue", "yellow"], [1]),
  after = frame(filled);
const read = (seq, positions = pos) => {
  const w = new SocketWatch();
  return seq.map((f, i) => w.step(f, positions, library, 0.5 * i));
};
test("No equipped roll from loose cards until a unique, stable placement", () => {
  const a = read([
    before,
    before,
    after,
    after,
    after,
    frame(icon(0, ["blue", "yellow"])),
    frame(icon(0, ["blue", "yellow"])),
  ]);
  assert.equal(a[0].length, 0);
  assert.deepEqual(a[1][0].effects, []);
  assert(!a[2].some((i) => i.host === host));
  assert.deepEqual(a[3][0].effects, [text.effect]);
  assert.equal(a[3][0].source, "Observed placement");
  const auto = socketPlan(a[3], library, {}, opener, [
    "Seed Repeater · Acorn Shot chance +12%",
  ]);
  assert.equal(auto.augments.length, 1);
  assert.equal(auto.socket.host, host);
  assert.equal(auto.socket.curse, "attached");
  assert.deepEqual(auto.context.fullSockets, [host]);
  assert.deepEqual(a[6][0].effects, []);
  assert.equal(socketPlan(a[6], library, {}, opener).socket, undefined);
});
test("Wrong grade, missing rim, duplicate changes, partial reads and single exposures cannot price a Cleanser", () => {
  for (const invalid of [
    [before, after, after],
    [
      before,
      before,
      frame(icon(0, ["blue", "yellow"])),
      frame(icon(0, ["blue", "yellow"])),
    ],
    [
      before,
      before,
      frame(icon(0, ["blue", "purple"], [1])),
      frame(icon(0, ["blue", "purple"], [1])),
    ],
    [
      before,
      before,
      ...Array(2).fill({
        ...after,
        icons: [filled, icon(1, ["green", "purple", "yellow"])],
      }),
    ],
    [before, before, { icons: [], cards: [] }, after, after],
    [
      { ...before, pending: { ...text, complete: false } },
      before,
      after,
      after,
    ],
  ])
    assert.equal(
      socketPlan(read(invalid).at(-1), library, {}, opener).socket,
      undefined,
    );
});
test("GSI and visible inventory must agree, including teammate, duplicate and single-host views", () => {
  const single = { icons: [filled], cards: [] };
  assert.equal(read([single, single], { 0: host })[1].length, 0);
  assert.equal(
    read(
      [
        { ...single, focus: "same" },
        { ...single, focus: "same" },
      ],
      { 0: host },
    )[1].length,
    1,
  );
  assert.equal(
    read([
      { ...after, focus: "other" },
      { ...after, focus: "other" },
    ])[1].length,
    0,
  );
  assert.equal(read([after, after], { 0: host, 1: host })[1].length, 0);
  assert.equal(read([after, after], { 0: host, 1: opener })[1].length, 0);
});
test("Hover labels stay on matching equipment. Explicit inspection overrides automatic targeting", () => {
  const card = { ...text, index: 1, host: "Butterfly" };
  const match = { ...after, cards: [card] };
  assert.equal(
    read([
      after,
      { ...after, cards: [{ ...card, host: "Power Treads" }] },
    ])[1][0].effects.length,
    0,
  );
  const rows = read([after, match])[1];
  const manual = inspectionFor(rows[1]);
  assert.equal(
    socketPlan(rows, library, {}, opener, [], manual).socket.host,
    boots,
  );
  const full = frame(icon(0, ["blue", "red"]), {
    cards: [
      {
        ...card,
        effect: "Eldritch · Health -30",
        tier: "Eldritch",
        curse: "full",
      },
    ],
  });
  const all = read([full, full])[1];
  assert.equal(all[0].curse, "full");
  assert.equal(socketPlan(all, library, {}, opener).socket, undefined);
});
test("Stale scans, lost GSI and reset discard all socket advice", () => {
  const w = new SocketWatch();
  w.step(before, pos, library, 0);
  w.step(before, pos, library, 0.5);
  w.step(after, pos, library, 1);
  assert.equal(w.step(after, pos, library, 1.5)[0].curse, "attached");
  assert.equal(w.step(after, pos, library, 6).length, 0);
  assert.equal(w.step(after, pos, library, 6.5)[0].effects.length, 0);
  assert.deepEqual(w.step(after, undefined, library, 7), []);
  w.reset();
  assert.deepEqual(w.step(after, pos, library, 8), []);
});
