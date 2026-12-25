import { navigator } from "./nav.mjs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4309, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const click = (name, scope = page) =>
    scope.getByRole("button", { name, exact: true }).click();
  const value = (name, v) => page.getByLabel(name, { exact: true }).fill(v);
  const capture = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".mc-coach .art")]
        .filter((el) => !el.closest("details:not([open])"))
        .every((el) => el.querySelector("img")?.naturalWidth > 0),
    );
    await page.screenshot({ path: "docs/" + name + ".png" });
  };
  const modal = page.getByRole("dialog");
  async function select(button, ...list) {
    await click(button);
    const search = modal.getByRole("textbox");
    for (const name of list) {
      await search.fill(name);
      await click(name, modal);
    }
    if (button !== "Change hero") await click("Apply", modal);
  }
  await page.goto("http://127.0.0.1:4309");
  await click("Timbersaw");
  await value("Gold available", "2,200");
  await click("Set 1 extra life");
  await select("Add Items & augments", "Kaya", "Ring of Tarrasque");
  await select("Add Souvenirs", "Warped Saw", "Fishing Pole");
  await select(
    "Select offers",
    "Moon Shard",
    "Bloodstone",
    "Octarine Core",
    "Force Staff",
  );
  await page.getByText("Enter 4 more prices").waitFor();
  for (const [name, price] of [
    ["Bloodstone", "1990"],
    ["Moon Shard", "1900"],
    ["Octarine Core", "2900"],
    ["Force Staff", "1600"],
  ])
    await value(name + " price", price);
  await page
    .locator(".plan-step[data-state=now]", { hasText: "Bloodstone" })
    .waitFor();
  await capture("coach");
  await click("Mark Bloodstone bought");
  assert.equal(await page.getByLabel("Gold available").inputValue(), "210");
  await click("Undo");
  assert.equal(await page.getByLabel("Gold available").inputValue(), "2200");
  await click("Souvenirs");
  await select(
    "Select souvenirs",
    "Gorgon's Gem",
    "Old Pebble",
    "Fishing Pole",
  );
  assert.equal(
    await page.locator(".mc-plan .act.main[aria-label$=picked]").count(),
    1,
  );
  await capture("choice");
  for (const w of [1360, 1024, 800, 390, 320]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const round of ["Shop", "Souvenirs"]) {
      await click(round);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        round + " " + w,
      );
    }
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  await click("Mark Gorgon's Gem picked");
  await page.getByText("Choose the souvenirs on screen").waitFor();
  assert.equal(await page.getByLabel("Gold available").inputValue(), "2200");
  await click("Shop");
  await page.reload();
  await page.getByRole("button", { name: "Inspect Gorgon's Gem" }).waitFor();
  await select("Change hero", "Sniper");
  assert.equal(await page.getByLabel("Gold available").inputValue(), "");
  await value("Gold available", "500");
  await select("Change hero", "Timbersaw");
  assert.equal(await page.getByLabel("Gold available").inputValue(), "2200");
  await click("Reset run");
  assert.equal(await page.locator(".mc-offer").count(), 0);
  await click("Undo");
  assert.equal(await page.locator(".mc-offer").count(), 4);
  assert.deepEqual(errors, []);
  console.log(
    "Coach tests passed for builds, prices, logging, undo, recovery, switching heroes and five widths.",
  );
} finally {
  await browser.close();
  await server.close();
}
