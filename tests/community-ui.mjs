import { navigator } from "./nav.mjs";
// Headless UX checks against a compiled AEGIS bundle. Block any remote traffic.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
const [captureDir, dist = "dist"] = process.argv.slice(2);
const server = await preview({
  build: { outDir: dist },
  preview: { host: "127.0.0.1", port: 4339, strictPort: true },
});
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
const url = "http://127.0.0.1:4339/";
try {
  const c = await browser.newContext({
    viewport: { width: 1360, height: 940 },
  });
  const errors = [];
  await c.route("**/*", (route) => {
    if (route.request().url().startsWith(url)) return route.continue();
    errors.push("Unexpected network access to " + route.request().url());
    return route.abort();
  });
  const page = await c.newPage();
  page.setDefaultTimeout(4500);
  page.on("pageerror", (e) => errors.push(e.message));
  const tab = page.locator(".cb");
  const dialog = tab.getByRole("dialog");
  const rows = tab.getByRole("article");
  const click = (name, scope = tab) =>
    scope.getByRole("button", { name, exact: true }).click();
  const field = (name, scope = tab) => scope.getByLabel(name, { exact: true });
  const add = async (link) => {
    const input = field("Build link");
    await input.fill(link);
    await input.press("Enter");
  };
  const widths = async () => {
    for (const width of [1360, 1024, 800, 390, 320, 1360]) {
      await page.setViewportSize({ width, height: width < 600 ? 750 : 940 });
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            ".cb,.cb-list,.cb-row,.cb-modal,.cb-modal fieldset",
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className || el.tagName),
      );
      assert.deepEqual(
        overflow,
        [],
        "Horizontal overflow at " + width + "px in " + overflow.join(", "),
      );
      if (width <= 390)
        assert(
          await field("Search builds").evaluate((el) => el.clientWidth > 220),
        );
    }
  };
  const capture = async (name) => {
    if (!captureDir) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: join(captureDir, "community-" + name + ".png"),
      fullPage: !(await dialog.count()),
    });
  };
  async function enter(expected) {
    await navigator(page).go("Library", "Community builds");
    await rows.nth(expected - 1).waitFor();
    assert.equal(await rows.count(), expected);
  }
  await page.goto(url);
  await enter(2);
  assert.equal(await tab.getByRole("switch", { checked: true }).count(), 2);
  assert.equal(await tab.getByText("Bundled example").count(), 2);
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".cb-row .art")).every(
      (el) => el.querySelector("img")?.naturalWidth > 0,
    ),
  );
  assert.match(await tab.textContent(), /1,638,455/);
  assert.match(await tab.textContent(), /255,113/);
  assert.match(await tab.textContent(), /212,291/);
  await widths();
  await capture("examples");
  await field("Sort builds").selectOption("damage");
  assert.match(await rows.first().textContent(), /2,127,837/);
  await field("Sort builds").selectOption("boss");
  assert.match(await rows.first().textContent(), /255,113/);
  await field("Sort builds").selectOption("saved");
  await add("javascript:alert(1)");
  await tab.getByRole("alert").waitFor();
  assert.equal(await dialog.count(), 0);
  await add("https://example.com/run/1?utm_medium=referral");
  await click("Save link", dialog);
  await rows.nth(2).waitFor();
  assert.equal(await rows.first().getByRole("switch").count(), 0);
  await page.reload();
  await enter(3);
  await field("Filter builds").selectOption("links");
  assert.equal(await rows.count(), 1);
  await add("https://example.com/run/1");
  await dialog.getByText(/Link already saved/).waitFor();
  await dialog.getByText("Paste report text").click();
  const paste = field("Report text", dialog);
  await paste.fill("No fields here");
  await click("Read report", dialog);
  await dialog.getByText(/No recognized fields/).waitFor();
  await paste.fill(
    [
      "Hero: Hoodwink",
      "Difficulty: 5",
      "Items: Daedalus, Power Treads",
      "Souvenirs: Seed Repeater",
      "Damage: 1,234,567",
      "Boss damage: 102,000",
      "Final boss damage: 65,876",
      "Run time: 41:15",
      "Item Base Stats on: Daedalus",
    ].join("\n"),
  );
  await click("Read report", dialog);
  assert.equal(await field("Hero", dialog).inputValue(), "Hoodwink");
  assert.equal(await field("Run time", dialog).inputValue(), "41:15");
  assert.equal(await field("Total damage", dialog).inputValue(), "1234567");
  assert.equal(await field("Boss damage", dialog).inputValue(), "102000");
  assert.equal(await field("Final boss", dialog).inputValue(), "65876");
  assert(await field("Daedalus", dialog).isChecked());
  await dialog.getByText("Paste report text").click();
  await dialog.getByLabel(/Title/).fill("Copied run");
  await dialog.getByLabel(/Notes/).fill("Two free sockets.");
  await widths();
  await capture("review");
  await field("Final boss", dialog).fill("200000");
  await click("Save changes", dialog);
  await dialog.getByRole("alert").waitFor();
  await field("Final boss", dialog).fill("65876");
  await click("Save changes", dialog);
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await rows.count(), 3);
  const copied = tab.getByRole("article", { name: "Copied run" });
  assert(await copied.getByRole("switch").isChecked());
  await copied.getByRole("switch").click();
  await field("Filter builds").selectOption("off");
  assert.equal(await rows.count(), 1);
  assert.equal(await copied.getByRole("switch").isChecked(), false);
  await field("Filter builds").selectOption("all");
  await click("Edit", copied);
  await click("Remove Daedalus", dialog);
  assert.equal(await field("Daedalus", dialog).count(), 0);
  await click("Add equipment", dialog);
  const item = field("Find equipment", dialog);
  await item.fill("Daedalus");
  await item.press("Enter");
  await click("Done", dialog);
  assert.equal(await field("Daedalus", dialog).isChecked(), false);
  await field("Power Treads", dialog).check();
  await click("Remove Seed Repeater", dialog);
  await click("Add souvenirs", dialog);
  const souvenir = field("Find souvenirs", dialog);
  await souvenir.fill("Seed Repeater");
  await click("Select Seed Repeater", dialog);
  await click("Done", dialog);
  await dialog.getByRole("switch").click();
  await click("Save changes", dialog);
  await dialog.waitFor({ state: "hidden" });
  assert.match(await copied.textContent(), /Item Base Stats on Power Treads/);
  await field("Search builds").fill("Seed Repeater copied");
  assert.equal(await rows.count(), 1);
  await click("Remove Copied run");
  assert.equal(await rows.count(), 0);
  await click("Undo");
  await copied.waitFor();
  assert.equal(await rows.count(), 3);
  await add("https://midwaystats.com/hero/hoodwink");
  assert.equal(await field("Hero", dialog).inputValue(), "Hoodwink");
  assert.equal(await dialog.getByRole("switch").count(), 0);
  await click("Save link", dialog);
  await rows.nth(3).waitFor();
  await field("Filter builds").selectOption("links");
  assert.equal(await rows.count(), 1);
  assert.match(await rows.first().textContent(), /Hero guide/);
  await field("Filter builds").selectOption("all");
  await capture("collection");
  await page.setViewportSize({ width: 390, height: 780 });
  await capture("mobile");
  await page.setViewportSize({ width: 1360, height: 940 });
  await click("Remove Seed Repeater + Daedalus");
  await add(
    "https://midwaymadness.org/publications/c1a261e1a135d212aedeac1359c3fa4e",
  );
  assert.equal(await field("Boss damage", dialog).inputValue(), "255113");
  await click("Save build", dialog);
  await rows.nth(3).waitFor();
  assert.equal(await tab.getByRole("button", { name: "Undo" }).count(), 0);
  await page.reload();
  await enter(4);
  assert.equal(await tab.getByRole("switch", { checked: true }).count(), 3);
  await click("Edit", copied);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  // Stub only the desktop command. No external service or game is contacted.
  await page.evaluate(() => {
    window.matchCalls = [];
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command !== "opendota_match")
          throw Error("Unexpected command " + command);
        window.isTauri = false;
        window.matchCalls.push([command, args]);
        if (window.matchCalls.length === 1) throw Error("Mocked offline match");
        return {
          seconds: 2475,
          players: [
            { hero: "Axe", items: ["Power Treads"], unknown: [] },
            {
              hero: "Hoodwink",
              items: ["Daedalus", "Daedalus", "Ballista"],
              unknown: [123456],
            },
          ],
        };
      },
    };
  });
  await add("https://dotabuff.com/matches/1234567890/overview");
  await dialog.getByText("1234567890").waitFor();
  assert.deepEqual(await page.evaluate(() => window.matchCalls), []);
  for (let count = 0; count < 2; count++) {
    await page.evaluate(() => {
      window.isTauri = true;
    });
    await click("Load match", dialog);
    if (!count) await dialog.getByText("Mocked offline match").waitFor();
  }
  assert.deepEqual(
    await page.evaluate(() => window.matchCalls),
    Array(2).fill(["opendota_match", { matchId: "1234567890" }]),
  );
  await dialog.getByText("1 unmapped item (#123456)").waitFor();
  assert.equal(await field("Hero", dialog).inputValue(), "");
  await click("Apply Hoodwink", dialog);
  assert.equal(await field("Hero", dialog).inputValue(), "Hoodwink");
  assert.equal(await field("Run time", dialog).inputValue(), "41:15");
  assert.equal(await field("Difficulty", dialog).inputValue(), "");
  assert.equal(await field("Boss damage", dialog).inputValue(), "");
  assert.equal(await field("Daedalus", dialog).count(), 1);
  assert.equal(await dialog.getByRole("switch").count(), 0);
  await widths();
  await capture("match");
  await field("Boss damage", dialog).fill("150000");
  await click("Apply Axe", dialog);
  assert.equal(await field("Daedalus", dialog).count(), 0);
  assert.equal(await field("Boss damage", dialog).inputValue(), "");
  await click("Save link", dialog);
  await rows.nth(4).waitFor();
  await add("https://www.opendota.com/matches/9876543210");
  await dialog.getByText("9876543210").waitFor();
  await click("Cancel", dialog);
  assert.equal(await page.evaluate(() => window.matchCalls.length), 2);
  assert.deepEqual(errors, []);
  console.log(
    "Community UI passed. Tested link validation, bookmarks, pasted reports, stats, editing, filters, guide isolation, mocked match import, restore, persistence, responsive widths and zero remote traffic.",
  );
} finally {
  await browser.close();
  await server.close();
}
