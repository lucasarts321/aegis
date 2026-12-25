import assert from "node:assert/strict";
import test from "node:test";
import {
  stageMarker,
  stagePixels,
  StageWatch,
  readStage,
} from "../src/stage.ts";

function scan(...titles) {
  const words = titles.map((text, i) => ({
    text,
    x: 1680 + i * 42,
    y: 9,
    w: 38,
    h: 13,
  }));
  return { width: 3440, height: 1440, preview: "", words };
}

test("only a complete English stage label in the top-center HUD identifies a stage", async () => {
  assert.equal(stageMarker(scan("STAGE", "1-2")), "1-2");
  assert.equal(stageMarker(scan("--STAGE", "1:", "FINALE")), "1-F");
  assert.equal(await readStage(scan("SIDESHOW", "2")), "S2");
  assert.equal(stageMarker(scan("STAGE", "2", "–", "3")), "2-3");
  const grand = scan("GRAND", "FINALE");
  for (const w of grand.words) w.y = 35;
  assert.equal(stageMarker(grand), "GF");
  for (const text of [
    "STAGE 3-4",
    "1:32",
    "BACKSTAGE",
    "1-2",
    "STAGE 1-",
    "TAGEO-",
    "STAGE 2-Z",
    "STAGE 3-1 FINAL",
    "STAGE I-1",
    "STAGE 1-2 STAGE 1-3",
    "SIDESHOW 3",
    "INTRO",
  ]) {
    assert.equal(stageMarker(scan(text)), undefined, text);
  }
  const bad = scan("STAGE 1-2");
  bad.words[0].x = 200;
  assert.equal(stageMarker(bad), undefined);
  bad.words[0].x = 1680;
  bad.words[0].y = 600;
  assert.equal(stageMarker(bad), undefined);
});

test("two consecutive reads establish the upcoming fight, including a late start", () => {
  for (const [marker, expected] of Object.entries({
    "1-1": "wave",
    "1-2": "wave",
    "1-3": "boss",
    S1: "wave",
    "2-1": "wave",
    "2-2": "wave",
    "2-3": "boss",
    S2: "wave",
    "3-1": "wave",
    "3-2": "approach",
    "3-3": "final",
  })) {
    const gate = new StageWatch();
    assert.equal(gate.step(), undefined);
    assert.equal(gate.step(marker), undefined);
    assert.equal(gate.step(), undefined);
    assert.equal(gate.step(marker), undefined);
    const label = marker.startsWith("S")
      ? "Sideshow " + marker.at(-1)
      : "Stage " + marker;
    assert.deepEqual(gate.step(marker), { stage: expected, label });
    assert.deepEqual(gate.step(undefined), { stage: expected, label });
    gate.reset();
    assert.equal(gate.step(), undefined);
  }
});

test("hints survive backstage rerolls, expire and clear at observed finales", () => {
  const watch = new StageWatch();
  watch.step("2-3");
  assert.equal(watch.step("2-3").stage, "boss");
  assert.equal(watch.step("3-2").stage, "boss");
  assert.equal(watch.step("3-2").stage, "approach");
  for (let i = 0; i < 100; i++) assert.equal(watch.step().stage, "approach");
  assert.equal(watch.step(), undefined);
  for (const end of ["1-F", "2-F", "GF"]) {
    watch.step("3-3");
    assert.equal(watch.step("3-3").stage, "final");
    watch.step(end);
    assert.equal(watch.step(end), undefined);
    assert.equal(watch.step("invalid"), undefined);
  }
});

// Sparse luma values from separate validation frames of the 1400×586 Rust
// JPEG preview. None of these frames was used for the reference digits.
const samples = {
  wave13:
    "HywwizeaIj2ZMDAfKTAauhodSwsvL0lITym5KTZYf09OFQIGB4+KAzUGCAYiAQICFpMFQU4DAiMBAQEDEAYHGQEBHgEABg8CDQkDAQEeBR8FAQAEGyEIDyIXHh8DAQAbIQ4FGwUlBgEBFl4uGB3yMfsmCQAADxgMERUEJQIAASQoti08ND499BABAQUMDBcNBhMEAAIqOyz7+zclSPoPAAECBgkXCgMJAQECKjMzNfsntvjrDwEBBAcJGBQDBQEBAi40OjX1MihBQAgBAQIGCDg=",
  wave32:
    "IS4uiVGXKzp8LzAhLC0hwBEayhUuL0hLTCSsKjOOLE1NEwMFAp2EA6sCBwUgAQQHEY0Dkp4DASMAAQEEEgMCAQEBHgAACREBAQ0FAgEcBCEFAQEAGR0RDxwdFwwCAQEcHQwIHAQkAwAACyj7KB7EKJkRAQEBFBcMFRYFJAIAABX7OzAmxfUuIQkAAQMJCx0LBBQBAQAW+jIqMMUhiiQAAQECCAkYDAMIAwEAFvs5sTDCMfsZBQABAwcJGRQDBAABARX6MyEywjw6GAABAQIECTk=",
  wave33:
    "IS0ujFKgLz+FLzAiLCwewwsVzhcvL0tNTSKkLDeTbU5NFQIFAqGFA6QCBgYhAQkIGIkFkVwBAyEAAQMFDAUJDAEBHQABBggDCQwBAQEZBx4DAQEAGSkWBB8cHgcAAQEaIAkIGAUgAgABAiD2IBkm8t4aBwEBDxUKFRsCHQAAAAo0Nnsl/TL7IAEAAQYLChoOBBACAQEO8DT72f0zaSIBAAECCAkXDQQIAQEAFfs5+i36L/snAQABAgcJGBADBQEBAA3ON/Qu+S03LwABAQIGCjw=",
  grand:
    "ICswMSgnKCgfLy8hKTAuJycnJyEvLkpJTU1LSktLSE9NFQIDBgcFCAYGBgUgAQEBAgEDAQMEAxoAAAEBBAIAAwEDJQIDAgIBAQUAAgIVBBsFAwIABwcDCQEBBQYBAwMbHQwLHSooBAIBBgIBBAUCAgIBBgYCBxohFmgJDsACAr2MAsABuwMCRQOYAgMHBhitYQijCFe3dgICAa4BA1oFtQMCBLcbRIAFopeenpgCnAOeAQICAiEDAgQDIB0EBAYCBgEDAwIABggBBQADBgIKCTQ=",
  backstage:
    "IDAwMSwoKSwfMTQgLC8wJyQoJx4qLkZKUUxLS0tNSktLDAcYGhoTDB4dGRMXByQhIhoPJigkGBMILCMcIxIrJCUeEQ0lJy4aEyYrJCkUFQUyCh4nIx0kFQcgMSslIyoZEA0UGRUFHwUbGiIXKBIIHysgIB8SGQ4LFhYZBRcFFOEY4BqyCrQgFuEV5AwLCRkPFgTLBNzKGcwRywmoHc7VltYSBwkVCRcDE7SwvUS1GAcFksOxvLK3BwkLFxMYAxQGDhMgDRcMCRcdDhQSGQ0GCzo=",
  menu: "BwUHBw0QCwwIBgYIBQYHEhETFQ8GBgcGBgcVFBITEggHBgcGCRUkFBQUDQgHCQcMFCcZFiQQCwcIDBkVEBQWOA8ICgUEExgaGRgxDgcLDAoTCgYFBAoLCQsKD19VSi82NDErChANJwgLA1xOQzw8NTE1M0hNOzMzLV48Rj8tMyIhKEM9PjgyLzE3ITAwKyozOTdLOTgxLTEtHy0tJy0vMS8nNS4uNS0wLjQvKi4pLysxNC4tMSosJygpLSkuKi8sLScpMi0qMB8iJSgfPckepB8=",
};
function pixels(name) {
  const data = new Uint8ClampedArray(1400 * 586 * 4),
    points = Buffer.from(samples[name], "base64");
  let offset = 0;
  function place(x, y) {
    const k = (1400 * y + x) * 4;
    const v = points[offset++];
    data.set([v, v, v, 255], k);
  }
  for (let y = 3; y <= 9; y++) for (let x = 667; x <= 727; x += 6) place(x, y);
  for (let y = 11; y <= 21; y += 2)
    for (let x = 658; x <= 742; x += 4) place(x, y);
  assert.equal(offset, points.length);
  return data;
}
test("preview glyphs distinguish near-neighbor digits and abstain on menu, backstage and occlusion", () => {
  for (const [sample, expected] of Object.entries({
    wave13: "1-3",
    wave32: "3-2",
    wave33: "3-3",
    grand: "GF",
    menu: undefined,
    backstage: undefined,
  })) {
    assert.equal(stagePixels(pixels(sample), 1400, 586), expected, sample);
  }
  const mixed = pixels("wave32"),
    other = pixels("wave33");
  for (let i = 0; i < 1400 * 10 * 4; i++) mixed[i] = (mixed[i] + other[i]) / 2;
  assert.equal(stagePixels(mixed, 1400, 586), undefined);
  const occluded = pixels("wave33");
  occluded.fill(245, 0, 6 * 1400 * 4);
  assert.equal(stagePixels(occluded, 1400, 586), undefined);
  assert.equal(stagePixels(new Uint8Array(32), 1400, 586), undefined);
  assert.equal(
    stagePixels(new Uint8Array(1400 * 586 * 4), 1400, 586),
    undefined,
  );
});

test("the backstage sign for the Grand Finale marks the last shop", () => {
  // Words the native reader returned for the last shop of a real run.
  const words = [
    { text: "BACKSTAGE", x: 1642, y: 35, w: 153, h: 19 },
    { text: "NEXT:", x: 1648, y: 96, w: 44, h: 11 },
    { text: "GRAND", x: 1699, y: 96, w: 55, h: 11 },
    { text: "FINALE", x: 1761, y: 96, w: 52, h: 11 },
  ];
  const at = (words) => ({ width: 3440, height: 1440, words });
  assert.equal(stageMarker(at(words)), "3-3");
  const watch = new StageWatch();
  assert.equal(watch.step(stageMarker(at(words))), undefined);
  assert.equal(watch.step(stageMarker(at(words)))?.stage, "final");
  // Any other sign, or one without "next", says nothing about the last shop.
  assert.equal(stageMarker(at([words[0], words[2], words[3]])), undefined);
  assert.equal(
    stageMarker(
      at([
        words[0],
        words[1],
        { ...words[2], text: "STAGE" },
        { ...words[3], text: "3-1" },
      ]),
    ),
    undefined,
  );
});
