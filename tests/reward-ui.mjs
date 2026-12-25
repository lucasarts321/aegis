import { navigator } from "./nav.mjs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { join } from "node:path";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4344, strictPort: true },
});
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 960 },
  });
  page.setDefaultTimeout(5400);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const click = (name, p = page) =>
    p.getByRole("button", { name, exact: true }).click();
  const pick = async (name, ...options) => {
    await click(name);
    const box = page.getByRole("dialog");
    for (const value of options) {
      await box.getByRole("textbox").fill(value);
      await click(value, box);
    }
    await click("Apply", box);
  };
  const panel = page.locator(".re-tools"),
    field = (name) => panel.getByLabel(name, { exact: true });
  const check = async (title) =>
    panel.getByText(title, { exact: true }).waitFor();
  const capture = async (part, name) => {
    if (process.argv[2])
      await part.screenshot({ path: join(process.argv[2], name + ".png") });
  };
  await page.goto("http://127.0.0.1:4344");
  await click("Hoodwink");
  await page.getByLabel("Gold available").fill("3488");
  await click("Set 1 extra life");
  await pick("Add Items & augments", "Butterfly");
  await pick("Add Souvenirs", "Seed Repeater");
  await click("Souvenirs");
  await pick(
    "Select souvenirs",
    "Bandit's Net",
    "Unicycle",
    "Legendary souvenir augment",
  );
  await page
    .getByText("Take Legendary souvenir augment", { exact: true })
    .waitFor();
  const comparison = page.locator(".re-pairs");
  await comparison.locator("summary").click();
  assert.match(await comparison.innerText(), /145 W · 67 L/);
  await capture(comparison, "offers");
  await click("Shop");
  await pick("Select offers", "Augment Cleanser");
  await page.getByLabel("Augment Cleanser price").fill("487");
  const { go } = navigator(page);
  await go("Build planner");
  await panel.locator("summary").click();
  await field("Equipped item").selectOption({ label: "Butterfly" });
  await field("Key augment").fill("Seed Repeater +12%");
  await field("Occupied sockets").selectOption("2");
  await field("Worth copying").selectOption("1");
  await field("Eldritch effect").selectOption("full");
  await field("Encounter or tool").selectOption("cleanser");
  await check("Do not cleanse");
  assert.equal(
    await page.getByText("Buy Augment Cleanser", { exact: true }).count(),
    0,
  );
  await field("Eldritch effect").selectOption("attached");
  await check("Cleanse the attached penalty");
  await capture(panel, "cleanser");
  await go("Now");
  await page.getByRole("heading", { name: "One buy" }).waitFor();
  await click("Mark Augment Cleanser bought");
  await go("Build planner");
  await check("In reserve");
  await field("Eldritch effect").selectOption("none");
  await field("Open socket").check();
  await field("Encounter or tool").selectOption("ditto");
  await field("Duplicate Augment price").fill("1600");
  await check("Isolate the best roll");
  await capture(panel, "ditto");
  await field("Encounter or tool").selectOption("doozy");
  await field("Worth copying").selectOption("2");
  await field("Augment Amplifier price").fill("1000");
  await field("+1 Item Charge price").fill("2000");
  await check("Take Augment Amplifier");
  for (const width of [1360, 1030, 801, 390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    const over = await panel.evaluate((p) =>
      [document.documentElement, p, ...p.querySelectorAll("label,div,section")]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((n) => n.className || n.tagName),
    );
    assert.deepEqual(over, [], "Overflow at " + width + " " + over);
    if ([1360, 390].includes(width)) await capture(panel, "doozy" + width);
  }
  await go("Edit run");
  await click("Reset run");
  assert.equal(await panel.locator(".re-stash").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Reward UI passed · pair samples · cleanser safety · reserve · Ditto · Doozy · run reset · five viewport widths",
  );
} finally {
  await browser.close();
  await server.close();
}
