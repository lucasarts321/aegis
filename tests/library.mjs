import { navigator } from "./nav.mjs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const server = await preview({
  preview: { host: "127.0.0.1", port: 4306, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(4500);
  await page.addInitScript(() => {
    localStorage.runs ??= JSON.stringify([
      {
        hero: "Timbersaw",
        outcome: "Win",
        at: 1000,
        damage: "",
        boss: "",
        kills: "",
        deaths: "",
        taken: "",
        notes: "Played with Arc Warden. Items: Pipe of Insight.",
        source: "Test",
      },
    ]);
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(r.status() + " " + r.url());
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const capture = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".art")]
        .filter(
          (el) =>
            el.getBoundingClientRect().top < innerHeight &&
            el.offsetWidth &&
            !el.closest("details:not([open])"),
        )
        .every((el) => el.querySelector("img")?.naturalWidth > 0),
    );
    await page.screenshot({ path: "docs/" + name + ".png" });
  };
  await page.goto("http://127.0.0.1:4306");
  await page.locator(".mc-roster-grid img").first().waitFor();
  await capture("heroes");
  const { go } = navigator(page);
  await click("Try sample shop");
  await capture("play");
  await go("Edit run");
  await page.locator(".mc-offer img").nth(6).waitFor();
  for (const w of [1360, 1024, 800, 390, 320]) {
    await page.setViewportSize({ width: w, height: 900 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Coach width " + w,
    );
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  await capture("preview");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "docs/compact.png", fullPage: true });
  await page.setViewportSize({ width: 1360, height: 900 });
  await go("Library");
  await page.locator(".gallery img").first().waitFor();
  await capture("library");
  await click("Timbersaw");
  await page.locator("dialog .kit img").first().waitFor();
  await capture("hero");
  await click("Warped Saw");
  await page.getByRole("dialog", { name: "Warped Saw" }).waitFor();
  await click("Back to Timbersaw");
  await click("See every item and souvenir for Timbersaw");
  assert.equal(await page.getByLabel("Hero pool").inputValue(), "Timbersaw");
  assert.equal(await page.locator(".gallery button").count(), 27);
  await page.locator(".kinds button").filter({ hasText: "Souvenirs" }).click();
  assert.equal(await page.locator(".gallery button").count(), 33);
  await capture("pool");
  await page.locator(".kinds button").filter({ hasText: "Heroes" }).click();
  for (const s of ["midway", "dota"]) {
    await click(s === "midway" ? "Midway of Madness" : "Dota 2");
    const records = catalog.filter((e) => e.collection === s);
    for (const k of new Set(records.map((e) => e.kind))) {
      await page
        .locator(".kinds button")
        .filter({ hasText: new RegExp("^" + k.slice(0, 3), "i") })
        .click();
      const count = records.filter((e) => e.kind === k).length;
      assert.equal(await page.locator(".gallery button").count(), count);
      if (k === "item" && s === "midway") await capture("items");
      if (k === "souvenir") await capture("souvenirs");
      for (const w of [1360, 1024, 800, 390, 320]) {
        await page.setViewportSize({ width: w, height: 900 });
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          k + " width " + w,
        );
      }
      await page.setViewportSize({ width: 1360, height: 900 });
    }
  }
  await go("Play");
  await go("Library");
  await page.locator(".kinds button").filter({ hasText: "Items" }).click();
  await page.getByLabel("Search library").fill("pipe");
  await click("Pipe of Insight");
  await page.getByRole("dialog", { name: "Pipe of Insight" }).waitFor();
  await page.keyboard.press("Escape");
  await go("Review");
  await page.locator(".run-row").first().click();
  await page.locator(".run-chip img").first().waitFor();
  await capture("journal");
  await page.getByRole("button", { name: "Inspect Arc Warden" }).click();
  await page.getByRole("dialog", { name: "Arc Warden" }).waitFor();
  await click("Close details");
  await page.reload();
  await go("Library");
  await page.locator(".gallery img").first().waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Library tests passed for " +
      catalog.length +
      " entries, search, details, journal and five widths",
  );
} finally {
  await browser.close();
  await server.close();
}
