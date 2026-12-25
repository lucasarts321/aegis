import { navigator } from "./nav.mjs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4305, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:4305");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const { go } = navigator(page);
  await click("Strength");
  assert.equal(
    await page.getByRole("button", { name: "Hoodwink", exact: true }).count(),
    0,
  );
  await page.getByLabel("Search heroes").fill("Dawnbreaker");
  assert.equal(await page.locator(".mc-roster-grid button").count(), 1);
  await click("All");
  await page.getByLabel("Search heroes").fill("");
  assert.equal(await page.locator(".mc-roster-grid button").count(), 31);
  await click("Try sample shop");
  await page.getByText("1,149").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await go("Edit run");
  await page.locator(".mc-offer img").nth(6).waitFor();
  await click("Add life");
  await page.getByText("47", { exact: true }).first().waitFor();
  await go("Review", "Runs");
  await click("Log run");
  await click("Save run");
  await page.reload();
  await go("Review", "Runs");
  await page.getByText("Arc Warden", { exact: true }).last().waitFor();
  await go("Review", "Recordings");
  await page.locator("input[type=file]").setInputFiles("tests/pattern.mp4");
  await page.getByLabel("Decision note").fill("Shop test");
  await click("Mark moment");
  await page.getByText("Shop test").first().waitFor();
  await click("Find similar frames");
  await page.getByText(/similar scene starts/).waitFor();
  const checkRetiredChat = async () => {
    assert.equal(await page.getByText("Archive", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("Coaching archive").count(), 0);
  };
  await checkRetiredChat();
  await go("Library");
  await page.setViewportSize({ width: 390, height: 844 });
  await checkRetiredChat();
  for (const name of [
    ["Setup"],
    ["Library", "Heroes and items"],
    ["Library", "Community builds"],
    ["Review", "Recordings"],
    ["Review", "Runs"],
    ["Play"],
  ]) {
    if (name[0] === "Setup") await page.locator(".status-chip").click();
    else await go(...name);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name.join(" "),
    );
  }
  await click("Try sample shop");
  await go("Edit run");
  await click("Inspect offered Cloak");
  await page.getByRole("dialog", { name: "Cloak" }).waitFor();
  assert.deepEqual(errors, []);
  console.log("UI smoke passed");
} finally {
  await browser.close();
  await server.close();
}
