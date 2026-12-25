import { navigator } from "./nav.mjs";
// Exercise the actual draft lifecycle, ranking and pin UI in a browser, offline.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { join } from "node:path";

const [captureDir, dist = "dist"] = process.argv.slice(2);
const port = 4359;
const url = "http://127.0.0.1:" + port + "/";
const server = await preview({
  build: { outDir: dist },
  preview: { host: "127.0.0.1", port, strictPort: true },
});
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 980 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(url))
      errors.push(req.url());
  });
  page.setDefaultTimeout(5000);
  const route = page.locator(".mc-route");
  const click = (name, scope = page) =>
    scope.getByRole("button", { name, exact: true }).click();
  const input = (name) => page.getByLabel(name, { exact: true });
  const pick = async (button, ...items) => {
    await click(button);
    const d = page.getByRole("dialog");
    for (const i of items) {
      await d.getByRole("textbox").fill(i);
      await click(i, d);
    }
    await click("Apply", d);
  };
  const shot = async (name) => {
    if (!captureDir) return;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll(".mc-route .art"))
        .filter((el) => !el.closest("details:not([open])"))
        .every((el) => el.querySelector("img")?.naturalWidth > 0),
    );
    await page.screenshot({
      path: join(captureDir, "route-" + name + ".png"),
      fullPage: true,
    });
  };
  const widths = async () => {
    for (const width of [
      1360, 1121, 1024, 860, 800, 690, 520, 390, 320, 1360,
    ]) {
      await page.setViewportSize({ width, height: 940 });
      const issues = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(".mc-route,.mc-route *"),
        ]
          .filter(
            (e) =>
              !e.matches(".mr-marker") &&
              e.clientWidth &&
              e.scrollWidth > e.clientWidth + 1,
          )
          .map((e) => e.className || e.tagName),
      );
      assert.deepEqual(
        issues,
        [],
        "Overflow at " + width + " in " + issues.join(" "),
      );
      if (width === 390) await shot("narrow");
    }
  };
  await page.goto(url);
  await click("Hoodwink");
  await input("Gold available").fill("971");
  await click("Set 1 extra life");
  await input("Next fight").selectOption("wave");
  assert.equal(await route.count(), 0);
  await pick("Add Souvenirs", "Seed Repeater");
  await pick("Add Items & augments", "Crystalys", "Power Treads");
  await pick("Select offers", "Energy Booster", "Maelstrom");
  await input("Energy Booster price").fill("1050");
  await input("Maelstrom price").fill("3200");
  await input("Edit Energy Booster bonus").click();
  await input("Energy Booster effect").fill(
    "Acorn Shot · Bonus damage +90 / Base damage +10%",
  );
  await input("Energy Booster effect").press("Enter");
  await page.evaluate(() => scrollTo(0, 0));
  const { go } = navigator(page);
  await go("Build planner");

  const pin = route.locator(".mr-pin");
  const tracked = route.locator(".mr-tracked");
  const toggle = () => route.locator("summary").click();
  assert.match(await route.locator(".mr-anchor").innerText(), /Seed Repeater/);
  assert.match(await pin.innerText(), /Energy Booster/);
  assert.match(await pin.innerText(), /1,050 gold/);
  assert.match(await pin.innerText(), /79 short now/);
  assert.match(await pin.innerText(), /Acorn Shot/);
  assert.match(
    await route.locator(".mr-reserve").innerText(),
    /971 gold for Energy Booster/,
  );
  await shot("pin");
  await toggle();
  const goals = route.locator(".mr-goal");
  assert.ok((await goals.count()) >= 2);
  assert.equal(await route.locator(".mr-marker").count(), await goals.count());
  assert.match(
    await route.locator(".mr-context").innerText(),
    /2 matching builds/,
  );
  const daedalus = goals.filter({ hasText: "Daedalus" }).first();
  assert.equal(await daedalus.getAttribute("data-stage"), "building");
  assert.match(await daedalus.innerText(), /Crystalys/);
  assert.match(await daedalus.innerText(), /Demon Edge/);
  assert.ok(await route.locator(".mr-socket").count());
  await shot("path");
  await widths();
  await click("Inspect target Daedalus", route);
  await click("Close details");
  await page.locator(".mc-evidence summary").click();
  await input("Run difficulty").selectOption("4");
  assert.match(
    await route.locator(".mr-context").innerText(),
    /No matching builds/,
  );
  assert.equal(await goals.locator(".mr-support").count(), 0);
  assert.match(
    await route.locator(".mr-details").innerText(),
    /equipment priorities/,
  );
  await input("Run difficulty").selectOption("5");
  await page.locator(".mc-evidence summary").click();
  await toggle();
  await input("Gold available").fill("");
  assert.equal(await pin.count(), 0);
  await input("Gold available").fill("971");
  await go("Edit run");
  await input("Next fight").selectOption("final");
  assert.equal(await pin.count(), 0);
  assert.equal(await route.locator(".mr-reserve").count(), 0);
  await input("Next fight").selectOption("wave");
  // Simulate the card metadata saved from a component seen in the live shop.
  await page.evaluate(() => {
    const slot = "coach.05.Hoodwink";
    const draft = JSON.parse(localStorage.getItem(slot));
    const component = draft.items.find((id) => draft.effects[id]);
    draft.cards = { [component]: { parent: "Soul Booster" } };
    localStorage.setItem(slot, JSON.stringify(draft));
  });
  await page.reload();
  await go("Build planner");
  assert.match(await pin.innerText(), /Pin the Soul Booster card/);
  await click("Mark as pinned");
  assert.equal(await pin.count(), 0);
  assert.match(await tracked.innerText(), /Energy Booster/);
  assert.equal(await input("Gold available").inputValue(), "971");
  await go("Edit run");
  await click("Clear offers");
  await go("Build planner");
  assert.equal(await pin.count(), 0);
  assert.match(await tracked.innerText(), /79 short now/);
  await page.reload();
  await go("Build planner");
  assert.match(await tracked.innerText(), /Acorn Shot/);
  assert.match(await tracked.innerText(), /Soul Booster card/);
  await input("Gold available").fill("1025");
  assert.match(await tracked.innerText(), /25 short now/);
  await input("Gold available").fill("1050");
  assert.match(await tracked.innerText(), /Within budget/);
  await shot("tracked");
  await go("Edit run");
  await pick("Select offers", "Energy Booster");
  await input("Energy Booster price").fill("1350");
  await input("Edit Energy Booster bonus").click();
  await input("Energy Booster effect").fill("Acorn Shot · Bounce count +3");
  await input("Energy Booster effect").press("Enter");
  await go("Build planner");
  assert.match(await pin.innerText(), /300 short now/);
  assert.match(await tracked.innerText(), /1,050 gold/);
  await click("Replace tracked pin");
  assert.match(await tracked.innerText(), /1,350 gold/);
  assert.match(await tracked.innerText(), /Bounce count/);
  assert.equal(await pin.count(), 0);
  await click("Clear pin");
  assert.equal(await tracked.count(), 0);
  // Reserving the first revive can make a currently affordable roll too expensive.
  await go("Edit run");
  await click("Remove life");
  await input("My role").selectOption("tank");
  await input("Gold available").fill("1400");
  await pick("Select offers", "Extra life");
  await input("Extra life price").fill("730");
  await go("Build planner");
  assert.match(
    await pin.innerText(),
    /Affordable now · 680 short after purchases/,
  );
  assert.equal(await route.locator(".mr-reserve").count(), 0);
  await shot("revive");
  await go("Edit run");
  await click("Reset run");
  assert.equal(await route.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Build route, live pin quote, retained pin, lifecycle and responsive layout passed.",
  );
} finally {
  await browser.close();
  await server.close();
}
