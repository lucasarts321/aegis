import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { pictures } from "./pictures.mjs";
import { detectComponents } from "../src/components.ts";
const entries = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const reading = { round: "shop", offers: [], warnings: [], reliable: true };
const word = { text: "450", x: 520, y: 385, w: 34, h: 16 };
const scan = { width: 1920, height: 1080, words: [word] };
test(
  "an icon next to a component quote can be reviewed but never auto-applied",
  pictures,
  async () => {
    const gloves = entries.find((e) => e.key === "gloves");
    const icon = await sharp("reference/" + gloves.path)
      .resize(58, 42, { fit: "fill" })
      .png()
      .toBuffer();
    const full = await sharp({
      create: { width: 1920, height: 1080, channels: 3, background: "#111418" },
    })
      .composite([{ input: icon, top: 372, left: 440 }])
      .png()
      .toBuffer();
    const jpeg = await sharp(full).resize(1400).jpeg().toBuffer();
    const { data, info } = await sharp(jpeg)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixels = { data, width: info.width, height: info.height };
    const result = detectComponents(scan, reading, pixels, entries);
    assert.equal(result.offers[0]?.id, "dota/item/gloves");
    assert.equal(result.offers[0].price, 450);
    assert.equal(result.reliable, false);
    assert.equal(
      detectComponents(
        { ...scan, words: [{ ...word, y: 960 }] },
        reading,
        pixels,
        entries,
      ),
      reading,
    );
    assert.equal(
      detectComponents(
        { ...scan, words: [{ ...word, text: "45O" }] },
        reading,
        pixels,
        entries,
      ),
      reading,
    );
    assert.equal(
      detectComponents(scan, { ...reading, round: "unknown" }, pixels, entries)
        .offers.length,
      0,
    );
  },
);
