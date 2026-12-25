import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { socketIcons, focusedHero } from "../src/socket-icons.ts";

const icons = JSON.parse(readFileSync("src/icons.json", "utf8"));
const palette = {
  blue: [2, 150, 250],
  yellow: [252, 241, 8],
  red: [252, 48, 0],
  purple: [250, 43, 250],
  green: [2, 212, 27],
  empty: [40, 40, 40],
};
// Build a synthetic native-resolution inventory strip. The icon body comes
// from the local catalog and no player screenshots are fixture inputs.
function hud() {
  const width = 290,
    height = 150,
    data = Buffer.alloc(4 * width * height);
  const put = (x, y, rgb) => data.set([...rgb, 255], 4 * (y * width + x));
  for (let x = 10; x < 280; x++) {
    put(x, 7, [145, 122, 97]);
    put(x, 11, [65, 59, 60]);
  }
  function item(slot, host, dots, rims = []) {
    const icon = Buffer.from(icons[host], "base64");
    const x = 18 + 88 * (slot % 3),
      y = 18 + 64 * Math.floor(slot / 3);
    for (let b = 0; b < 60; b++)
      for (let a = 0; a < 80; a++) {
        const offset = 3 * (6 * Math.floor(b / 10) + Math.floor((a * 6) / 80));
        put(x + a, y + b, icon.subarray(offset, offset + 3));
      }
    dots.forEach((color, i) => {
      if (!color) return;
      const cx = x + 9 + 9 * (i % 2),
        cy = y + 52 - i * 5;
      for (let b = -6; b < 6; b++)
        for (let a = -6; a < 6; a++) {
          const d = Math.hypot(a + 0.5, b + 0.5);
          if (d <= 5.5)
            put(
              cx + a,
              cy + b,
              d < 3.7
                ? palette[color]
                : rims.includes(i)
                  ? [100, 15, 8]
                  : [50, 50, 50],
            );
        }
      if (color === "empty") {
        put(cx + 2, cy + 3, [248, 255, 255]);
        put(cx + 3, cy + 2, [254, 255, 248]);
      }
    });
  }
  return {
    put,
    item,
    read: () =>
      socketIcons({
        width: 3440,
        height: 1440,
        hud: { width, height, rgba: data.toString("base64") },
      }),
  };
}
test("HUD binds active slots and retains ordered empty sockets separately from red centers and borders", () => {
  const h = hud();
  h.item(1, "midway/item/butterfly", ["blue", "purple", "yellow"], [2]);
  h.item(3, "midway/item/mage_slayer", [
    "blue",
    "blue",
    "red",
    "yellow",
    "empty",
  ]);
  h.item(5, "midway/item/desolator", ["purple", "blue", "empty"], [1]);
  assert.deepEqual(h.read(), [
    {
      slot: 1,
      host: "midway/item/butterfly",
      occupied: 3,
      empty: 0,
      colors: ["blue", "purple", "yellow"],
      redRims: [2],
    },
    {
      slot: 3,
      host: "midway/item/mage_slayer",
      occupied: 4,
      empty: 1,
      colors: ["blue", "blue", "red", "yellow", "empty"],
      redRims: [],
    },
    {
      slot: 5,
      host: "midway/item/desolator",
      occupied: 2,
      empty: 1,
      colors: ["purple", "blue", "empty"],
      redRims: [1],
    },
  ]);
  h.item(1, "midway/item/butterfly", ["blue", "purple", "yellow"]);
  assert.deepEqual(h.read()[0].redRims, []);
});

test("Empty sockets require a distinct glint and missing marks break a run", () => {
  const h = hud();
  h.item(0, "midway/item/boots", ["empty"]);
  h.item(2, "midway/item/wraith_band", ["empty", "empty"]);
  h.item(4, "midway/item/power_treads", ["green", null, "yellow"]);
  assert.deepEqual(
    h.read().map((r) => [r.slot, r.occupied, r.empty]),
    [
      [0, 0, 1],
      [2, 0, 2],
    ],
  );
  for (const [x, y] of [
    [29, 73],
    [30, 72],
  ])
    h.put(x, y, [40, 40, 40]);
  assert.deepEqual(
    h.read().map((r) => r.slot),
    [2],
  );
});

test("Reject unsupported, corrupt and obscured input, including a panel with no upper rail", () => {
  const h = hud();
  h.item(1, "midway/item/butterfly", ["blue", "purple", "yellow"]);
  for (let x = 0; x < 290; x++) h.put(x, 7, [0, 0, 0]);
  assert.deepEqual(h.read(), []);
  for (const row of [
    undefined,
    {},
    { width: 1, height: 2, rgba: "123456789000" },
    { width: 290, height: 150, rgba: "?".repeat(232000) },
  ])
    assert.deepEqual(socketIcons({ width: 3440, height: 1440, hud: row }), []);
});

test("Visible nameplate identifies a teammate even with identical starting equipment", () => {
  const entries = JSON.parse(
    readFileSync("reference/midway/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection: "midway" }));
  const title = (text, x, w, y = 1228) => ({ text, x, y, w, h: 12 });
  const focus = (...words) =>
    focusedHero({ width: 3440, height: 1440, words }, entries);
  assert.equal(
    focus(title("Lina", 1291, 47), title("Hoodwink", 1254, 120, 998)),
    "Lina",
  );
  assert.equal(
    focus(title("Breaker", 1307, 85), title("Spirit", 1236, 60)),
    "Spirit Breaker",
  );
  assert.equal(focus(title("Axe", 1294, 37)), "Axe");
  assert.equal(focus(title("HOOD", 1254, 120)), undefined);
  assert.equal(focus(title("HOODWINK", 1840, 120)), undefined);
  assert.equal(
    focus(title("Lina", 1291, 47), title("Axe", 1294, 37)),
    undefined,
  );
  assert.equal(focus(title("HOODWINK", 1254, 120)), "Hoodwink");
});
test("Reject the green transition tint that can hide unoccupied sockets", () => {
  const h = hud();
  h.item(3, "midway/item/mage_slayer", [
    "blue",
    "blue",
    "red",
    "yellow",
    "empty",
  ]);
  for (let x = 0; x < 290; x++) h.put(x, 7, [76, 99, 74]);
  assert.deepEqual(h.read(), []);
});
