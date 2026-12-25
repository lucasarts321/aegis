import { navigator } from "./nav.mjs";
// Run against a built AEGIS bundle. No live GSI or Dota connection.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { join } from "node:path";

const [captureDir, dist = "dist"] = process.argv.slice(2);
const server = await preview({
  build: { outDir: dist },
  preview: { host: "127.0.0.1", port: 4327, strictPort: true },
});
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 960 },
  });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const click = (name, scope = page) =>
    scope.getByRole("button", { name, exact: true }).click();
  const input = (name) => page.getByLabel(name, { exact: true });
  const set = (name, value) => input(name).selectOption(value);
  const pick = async (button, ...names) => {
    await click(button);
    const modal = page.getByRole("dialog");
    for (const name of names) {
      await modal.getByRole("textbox").fill(name);
      await click(name, modal);
    }
    await click("Apply", modal);
  };
  const capture = async (name) => {
    if (!captureDir) return;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll(".mc-coach .art"))
        .filter((el) => !el.closest("details:not([open])"))
        .every((el) => el.querySelector("img")?.naturalWidth > 0),
    );
    await page.screenshot({
      path: join(captureDir, name + ".png"),
      fullPage: true,
    });
  };
  const widths = async () => {
    for (const width of [1360, 1024, 800, 390, 320]) {
      await page.setViewportSize({ width, height: 950 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "overflow at " + width,
      );
      if (width === 390) await capture("narrow");
    }
    await page.setViewportSize({ width: 1360, height: 960 });
  };
  const openOther = async (name, verb = "bought") => {
    if (await page.locator("details.mc-rest").count()) {
      if (!(await input("Mark " + name + " " + verb).isVisible())) {
        await page.locator("details.mc-rest summary").click();
      }
    }
    await click("Mark " + name + " " + verb);
  };
  await page.goto("http://127.0.0.1:4327");
  await click("Hoodwink");
  await input("Gold available").fill("5142");
  await click("Set 1 extra life");
  await set("Next fight", "approach");
  await set("My role", "wave");
  await click("Edit lineup");
  await set("Teammate 1", "Axe");
  await set("Teammate 2", "Spirit Breaker");
  await set("Teammate 3", "Lina");
  assert.equal(
    await input("Teammate 2").locator("option[value=Axe]").count(),
    0,
  );
  assert.equal(
    await input("Teammate 2").locator("option[value=Hoodwink]").count(),
    0,
  );
  await set("Team needs", "damage");
  await pick(
    "Add Items & augments",
    "Dragon Lance",
    "Butterfly",
    "Daedalus",
    "Mage Slayer",
    "Power Treads",
    "Desolator",
    "Shawl",
  );
  await pick("Add Souvenirs", "Bandit's Net", "Seed Repeater");
  const first = "midway/souvenir/dark_carnival_relic_seed_repeater";
  await set("First souvenir", first);
  await page.locator(".mc-swaps summary").click();
  await set("Swap in Shawl", "2");
  await set("Swap in Daedalus", "2");
  await page.locator(".mc-swaps summary").click();
  const active = page.locator(".mc-active-bonuses");
  await active.locator("summary").click();
  await input("Active bonus").fill("Seed Repeater +9% Acorn Shot chance");
  await click("Add bonus");
  await click("Seed Repeater +9% Acorn Shot chance");
  await input("Active bonus").fill("Seed Repeater +12% Acorn Shot chance");
  await click("Save");
  await active.locator("summary").click();
  const eul = "Eul's Scepter of Divinity";
  const prices = [
    [eul, 3100],
    ["Pipe of Insight", 2906],
    ["Acorn Shot", 1584],
    ["Seed Repeater augment", 1584],
    ["Extra life", 680],
    ["Black King Bar", 3159],
  ];
  await pick("Select offers", ...prices.map(([name]) => name));
  for (const [name, price] of prices)
    await input(name + " price").fill(String(price));
  await input("Edit Acorn Shot bonus").click();
  await input("Acorn Shot effect").fill("+3 bounces");
  await input("Acorn Shot effect").press("Enter");
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture("lineup");
  const { go } = navigator(page);
  await go("Build planner");
  const evidence = page.locator(".mc-evidence");
  const expand = () => evidence.locator("summary").click();
  await expand();
  assert.match(await evidence.innerText(), /2 matching builds/);
  assert.match(await evidence.innerText(), /212,291/);
  await set("Run difficulty", "4");
  assert.match(await evidence.innerText(), /No matching builds/);
  await set("Run difficulty", "5");
  await input("Use community builds").uncheck();
  assert.doesNotMatch(await evidence.innerText(), /2 matching builds/);
  await input("Use community builds").check();
  await click("Full sockets on Daedalus");
  await capture("evidence");
  await widths();
  await expand();
  await go("Edit run");
  await page.reload();
  await input("First souvenir").waitFor();
  assert.equal(await input("First souvenir").inputValue(), first);
  assert.equal(await input("Next fight").inputValue(), "approach");
  assert.equal(await input("My role").inputValue(), "wave");
  assert.equal(await input("Team needs").inputValue(), "damage");
  assert.equal(await input("Acorn Shot effect").inputValue(), "+3 bounces");
  assert.match(await page.locator(".mc-warnings").innerText(), /Eul/);
  assert.match(await active.textContent(), /12%/);
  await go("Build planner");
  await expand();
  assert.equal(
    await input("Full sockets on Daedalus").getAttribute("aria-pressed"),
    "true",
  );
  await expand();
  await go("Edit run");
  await capture("shop");
  await openOther("Seed Repeater augment");
  assert.equal(await input("Gold available").inputValue(), "3558");
  assert.match(await active.textContent(), /Seed Repeater augment/);
  await click("Undo");
  await click("Souvenirs");
  await pick("Select souvenirs", "Rare souvenir augment", "Side Gunner");
  await capture("souvenir");
  await openOther("Rare souvenir augment", "picked");
  assert.equal(await input("Gold available").inputValue(), "5142");
  assert.match(await active.textContent(), /Rare souvenir augment/);
  await click("Reset run");
  assert.equal(await input("Next fight").inputValue(), "unknown");
  assert.equal(await input("Team needs").inputValue(), "auto");
  assert.equal(await input("My role").inputValue(), "auto");
  assert.equal(await page.locator(".mc-portraits .art").count(), 0);
  assert.doesNotMatch(await active.textContent(), /Rare souvenir augment/);
  await set("Next fight", "final");
  await set("My role", "tank");
  await click("Set 0 extra lives");
  await input("Gold available").fill("4908");
  await pick("Select offers", "Extra life", "Item Base Stats");
  await input("Extra life price").fill("680");
  await input("Item Base Stats price").fill("990");
  await capture("lives");
  for (const balance of ["4228", "3548", "2868"]) {
    await openOther("Extra life");
    assert.equal(await input("Gold available").inputValue(), balance);
  }
  assert.equal(await input("Extra life price").count(), 0);
  assert.ok(await input("Add life").isDisabled());
  assert.deepEqual(errors, []);
  console.log(
    "Run strategy tests passed for team needs, slot swaps, Eul’s, bonuses, random rolls, life purchases, restore, reset and five viewports.",
  );
} finally {
  await browser.close();
  await server.close();
}
