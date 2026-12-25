import { navigator } from "./nav.mjs";
// The packaged replay archive must render and filter entirely offline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";

const [captureDir, dist = "dist"] = process.argv.slice(2);
const book = JSON.parse(readFileSync(join(dist, "intelligence.json"), "utf8"));
const seed = book.cohorts.find(
  (c) => c.hero === "Hoodwink" && c.opener === "Seed Repeater",
);
assert.ok(seed?.wins >= 10);
const byKey = (key) => seed.rolls.find((r) => r.key === key);
const bounce = byKey("hoodwink_acorn_shot_bounce_count");
const dmg = byKey("hoodwink_acorn_shot_base_damage_pct");
assert.ok(bounce && dmg);
const url = "http://127.0.0.1:4379/";
const server = await preview({
  build: { outDir: dist },
  preview: { host: "127.0.0.1", port: 4379, strictPort: true },
});
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 970 },
  });
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    if (r.request().url().startsWith(url)) return r.continue();
    errors.push(r.request().url());
    return r.abort();
  });
  const click = (name, parent = page) =>
    parent.getByRole("button", { name, exact: true }).click();
  const field = (name, parent = page) =>
    parent.getByLabel(name, { exact: true });
  const coach = page.locator(".ai-coach"),
    browse = page.locator(".ai-browser");
  const pick = async (name, value) => {
    await click(name);
    const d = page.getByRole("dialog");
    await d.getByRole("textbox").fill(value);
    await click(value, d);
    await click("Apply", d);
  };
  const widths = async (panel) => {
    for (const width of [
      1360, 1121, 1024, 911, 820, 646, 550, 390, 320, 1360,
    ]) {
      await page.setViewportSize({ width, height: 970 });
      const overflow = await panel.evaluate((el) =>
        [document.documentElement, el, ...el.querySelectorAll("*")]
          .filter(
            (node) =>
              node.clientWidth && node.scrollWidth > node.clientWidth + 1,
          )
          .map((node) => node.className || node.tagName),
      );
      assert.deepEqual(
        overflow,
        [],
        "Horizontal overflow in " + overflow.join(", ") + " at " + width,
      );
    }
  };
  const capture = async (name, panel) => {
    if (!captureDir) return;
    await panel.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    await panel.locator(".art img").first().waitFor();
    await panel.screenshot({
      path: join(captureDir, "augment-" + name + ".png"),
    });
  };
  const metric = async (row, shade, hits, total) => {
    const measure = row.locator('[data-shade="' + shade + '"]');
    assert.ok(
      (await measure.getAttribute("aria-label")).endsWith(
        " · " + hits + " of " + total,
      ),
    );
    if (!total) assert.match(await measure.innerText(), /No sample/);
  };
  const row = (parent, roll) =>
    parent.locator(".ai-row").filter({ hasText: roll.label }).first();
  await page.goto(url);
  await click("Hoodwink");
  assert.equal(await coach.count(), 0);
  await field("Gold available").fill("971");
  await click("Set 1 extra life");
  await pick("Add Souvenirs", "Seed Repeater");
  const { go } = navigator(page);
  await go("Build planner");
  await coach.locator(".ai-title").waitFor();
  assert.match(
    await coach.locator(".ai-title").innerText(),
    /Augments to chase/,
  );
  await go("Edit run");
  await pick("Select offers", "Energy Booster");
  await field("Energy Booster price").fill("1050");
  await field("Edit Energy Booster bonus").click();
  const effect = field("Energy Booster effect");
  await effect.fill("Acorn Shot · Bonus damage +90 / Base damage +10%");
  await effect.press("Enter");
  await go("Build planner");
  await coach.locator(".ai-now").waitFor();
  assert.match(await coach.locator(".ai-now").innerText(), /Energy Booster/);
  await coach.locator(".ai-title").click();
  const matched = row(coach, dmg);
  assert.equal(await matched.getAttribute("data-offered"), "true");
  await metric(matched, "win", dmg.wins, seed.wins);
  await metric(matched, "repeat", dmg.stacked, seed.wins);
  await metric(matched, "loss", dmg.late, seed.late);
  await capture("coach", coach);
  await widths(coach);
  await go("Edit run");
  await field("Edit Energy Booster bonus").click();
  await effect.fill("Acorn Shot · Bonus damage +90 / Base damage");
  await effect.press("Enter");
  assert.equal(await coach.locator(".ai-now").count(), 0);
  await go("Build planner");
  await page.locator(".mc-evidence summary").click();
  await field("Run difficulty").selectOption("4");
  assert.equal(await coach.count(), 0);
  await field("Run difficulty").selectOption("5");
  await coach.waitFor();
  await go("Library", "Community builds");
  await browse.locator(".ai-title").click();
  const hero = field("Augment hero", browse),
    pickOpener = field("Augment opener", browse);
  assert.equal(await hero.inputValue(), "Hoodwink");
  assert.equal(await pickOpener.inputValue(), "Seed Repeater");
  assert.equal(await hero.locator("option").count(), book.meta.heroes);
  assert.equal(
    await pickOpener.locator("option").count(),
    book.cohorts.filter((c) => c.hero === "Hoodwink").length,
  );
  await widths(browse);
  await capture("browser", browse);
  await click("Abilities", browse);
  const hit = row(browse, bounce);
  await metric(hit, "win", bounce.wins, seed.wins);
  await metric(hit, "repeat", bounce.stacked, seed.wins);
  await field("Loss sample", browse).selectOption("all");
  await metric(hit, "loss", bounce.losses, seed.losses);
  const host = hit.locator("button.ai-host:enabled").first();
  await host.click();
  await click("Close details");
  await click("Utility", browse);
  assert.equal(
    await browse.locator(".ai-row:not([data-kind=utility])").count(),
    0,
  );
  await row(browse, byKey("item_stat_bonus")).waitFor();
  await click("Souvenirs", browse);
  await row(browse, byKey("relic_seed_repeater_chance")).waitFor();
  await click("All rolls", browse);
  await browse.locator(".ai-more").click();
  assert.equal(await browse.locator(".ai-row").count(), seed.rolls.length);
  await browse.locator(".ai-more").click();
  await browse.locator(".ai-method summary").click();
  await browse.locator(".ai-method p").first().waitFor();
  await hero.selectOption("Axe");
  assert.equal(await hero.inputValue(), "Axe");
  const axe = book.cohorts
    .filter((c) => c.hero === "Axe")
    .sort((a, b) => b.wins - a.wins || a.opener.localeCompare(b.opener));
  assert.equal(await pickOpener.inputValue(), axe[0].opener);
  await pickOpener.selectOption(axe.at(-1).opener);
  const small = book.cohorts.find((c) => c.wins < 10 && c.rolls.length);
  if (small) {
    await hero.selectOption(small.hero);
    await pickOpener.selectOption(small.opener);
    await browse.locator(".ai-low").first().waitFor();
    await widths(browse);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Augment explorer passed · hero and opener filters, matching offers, stack shares, late and all losses, hosts, difficulty and responsive layouts",
  );
} finally {
  await browser.close();
  await server.close();
}
