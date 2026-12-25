import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { pictures } from "./pictures.mjs";
import {
  matchSouvenirs,
  readSouvenirs,
  souvenirRow,
} from "../src/souvenir-icons.ts";

const catalog = JSON.parse(
  readFileSync(
    new URL("../reference/midway/catalog.json", import.meta.url),
    "utf8",
  ),
)
  .filter((e) => e.kind === "souvenir")
  .map((e) => ({ ...e, collection: "midway" }));
const label = { text: "SOUVENIRS", x: 2901, y: 1311, w: 117, h: 14 };
const scan = { width: 3440, height: 1440, words: [label], preview: "" };
const width = 1400,
  height = 586;

// Only local catalog art, simulated OCR and a flat background enter the test.
// The preview and its JPEG compression are entirely in memory.
async function fixture(names, brightness = 1) {
  const data = Buffer.alloc(width * height * 3, 40);
  for (const [i, name] of names.entries()) {
    const row = catalog.find((e) => e.name === name);
    const raw = await sharp(
      readFileSync(new URL("../reference/" + row.path, import.meta.url)),
    )
      .resize(24, 24, { fit: "cover" })
      .removeAlpha()
      .raw()
      .toBuffer();
    const left = Math.round(1210 + (i - (names.length - 1) / 2) * 24) - 12;
    const top = 549;
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 24; x++) {
        if ((y - 11.5) ** 2 + (x - 11.5) ** 2 > 11.5 ** 2) continue;
        const from = 3 * (y * 24 + x),
          to = 3 * ((top + y) * width + left + x);
        for (let c = 0; c < 3; c++) data[to + c] = raw[from + c] * brightness;
      }
    }
  }
  const jpeg = await sharp(data, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 80 })
    .toBuffer();
  return {
    width,
    height,
    data: await sharp(jpeg).ensureAlpha().raw().toBuffer(),
  };
}
const detect = (pixels, screen = scan, hero = "Hoodwink") =>
  matchSouvenirs(screen, catalog, hero, pixels).map((e) => e.name);

test(
  "Recognizes centered single and multi-icon rows in an ultrawide JPEG preview",
  pictures,
  async () => {
    const row = [
      "Seed Repeater",
      "Olympian Gauntlets",
      "Bandit's Net",
      "Gorgon's Gem",
    ];
    for (let n = 1; n <= row.length; n++) {
      const names = row.slice(0, n);
      assert.deepEqual(detect(await fixture(names)), names);
    }
  },
);
test(
  "Rejects missing or misplaced HUD labels and incompatible or unknown heroes",
  pictures,
  async () => {
    const pixels = await fixture(["Seed Repeater"]);
    for (const words of [
      [],
      [label, label],
      [{ ...label, x: 1900 }],
      [{ ...label, text: "SOUVENIR" }],
    ]) {
      assert.deepEqual(detect(pixels, { ...scan, words }), []);
    }
    assert.deepEqual(detect(pixels, scan, "Axe"), []);
    assert.deepEqual(detect(pixels, scan, ""), []);
    assert.deepEqual(await readSouvenirs(scan, catalog, "Hoodwink"), []);
  },
);
test(
  "Rejects blank, cooldown-darkened and duplicate artwork even when one hero is eligible",
  pictures,
  async () => {
    assert.deepEqual(detect(await fixture([])), []);
    assert.deepEqual(detect(await fixture(["Seed Repeater"], 0.23)), []);
    // Bombastic Ordnance has the same picture as Explosive Boots.
    assert.deepEqual(detect(await fixture(["Explosive Boots"])), []);
  },
);

test(
  "The first souvenir is the leftmost of a complete row",
  pictures,
  async () => {
    const first = async (names, hide) => {
      const pixels = await fixture(names);
      // Cover one icon, as a tooltip would.
      if (hide !== undefined) {
        const left =
          Math.round(1210 + (hide - (names.length - 1) / 2) * 24) - 12;
        for (let y = 549; y < 573; y++)
          pixels.data.fill(
            40,
            (y * width + left) * 4,
            (y * width + left + 24) * 4,
          );
      }
      return souvenirRow(scan, catalog, "Hoodwink", pixels).first?.name;
    };
    const row = ["Seed Repeater", "Olympian Gauntlets", "Gorgon's Gem"];
    for (let n = 1; n <= 3; n++)
      assert.equal(await first(row.slice(0, n)), "Seed Repeater");
    assert.equal(await first(row, 0), undefined, "the first one is covered");
    assert.equal(await first(row, 1), undefined, "a gap in the middle");
    assert.equal(await first(row, 2), undefined, "the last one is covered");
  },
);
// From a Spirit Breaker run on 1.11: nine shops where a lone Old Pebble
// went unread. A darker, flatter picture has the same effect here.
test("Reads a dark souvenir that stands alone", pictures, async () => {
  const pixels = async (gain) => {
    const p = await fixture(["Old Pebble"]);
    for (let i = 0; i < p.data.length; i++)
      if (i % 4 < 3) p.data[i] = 28 + (p.data[i] - 28) * gain;
    return p;
  };
  assert.deepEqual(detect(await pixels(1), scan, "Spirit Breaker"), [
    "Old Pebble",
  ]);
  assert.deepEqual(detect(await pixels(0.72), scan, "Spirit Breaker"), [
    "Old Pebble",
  ]);
});
