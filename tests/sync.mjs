import { navigator } from "./nav.mjs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const catalog = ["midway", "dota"].flatMap((collection) =>
  read("reference/" + collection + "/catalog.json").map((e) => ({
    ...e,
    collection,
  })),
);
const shop = read(".work/vision-shop.json"),
  souvenir = read(".work/vision-souvenir.json");
const server = await preview({
  preview: { host: "127.0.0.1", port: 4311, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(
    ({ catalog, shop, souvenir }) => {
      window.isTauri = true;
      window.frame = {
        map: { name: "camp", matchid: "815" },
        hero: { name: "npc_dota_hero_shredder" },
        gold: 2756,
        items: {
          slot0: { name: "item_boots" },
          neutral0: { name: "item_dark_carnival_souvenir_activator" },
        },
        emptyItemSlots: ["slot1", "slot2", "slot3", "slot4", "slot5"],
      };
      window.session = 100;
      window.failure =
        "Port 41906 is busy. Sensitive detail must stay on the PC.";
      window.delivery = "waiting";
      window.scans = {
        shop,
        souvenir,
        empty: { ...shop, words: [] },
        combat: {
          width: 3440,
          height: 1440,
          preview: "",
          words: [{ text: "STAGE 3-3", x: 1660, y: 9, w: 120, h: 14 }],
        },
        fuzzy: {
          ...shop,
          words: shop.words.map((w) =>
            w.text === "INSIGHT" ? { ...w, text: "INSIGXT" } : w,
          ),
        },
      };
      window.screenKey = "shop";
      window.calls = 0;
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "reviewed_runs") {
            const row = {
              id: "sample-1",
              source: "Reviewed fixture",
              hero: "Axe",
              outcome: "Win",
              damage: "1030",
              boss: "321",
              kills: "6",
              deaths: "0",
              taken: "91",
              notes: "Test run",
            };
            const batch = [row, { ...row }];
            if (window.nextBatch)
              batch.push({ ...row, id: "sample-2", source: "Another fixture" });
            return batch;
          }
          if (cmd === "gsi_live")
            return {
              enabled: true,
              session: window.session,
              live: window.frame,
              last: Date.now() - (window.stale ? 20000 : 0),
              error: window.failure,
            };
          if (cmd === "scan_dota") {
            window.calls++;
            window.lastScanSession = args?.reviewSession;
            return window.scans[window.screenKey];
          }
          if (cmd === "scan_photo") {
            if (!(args instanceof Uint8Array))
              throw Error("expected binary IPC");
            return window.scans[window.screenKey];
          }
          if (cmd === "phone_status") return window.delivery;
          if (cmd === "phone_start")
            return "http://127.0.0.1:4311/#" + "ac".repeat(16);
          if (cmd === "phone_stop") window.shareStopped = true;
          if (cmd === "phone_update") window.lastCue = args.cue;
        },
      };
    },
    { catalog, shop, souvenir },
  );
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const visible = async (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  const capture = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".mc-coach .art")]
        .filter((el) => !el.closest("details:not([open])"))
        .every((el) => el.querySelector("img")?.naturalWidth > 0),
    );
    await page.screenshot({ path: "docs/" + name + ".png" });
  };
  const setScreen = (key) =>
    page.evaluate((k) => {
      window.screenKey = k;
    }, key);
  const input = (name) => page.getByLabel(name, { exact: true });
  const gold = async (v) =>
    page.waitForFunction(
      (g) =>
        document.querySelector('[aria-label="Gold available"]')?.value === g,
      String(v),
    );
  await page.goto("http://127.0.0.1:4311");
  const { go, setup, dialog } = navigator(page);
  await visible("I can’t hear Dota");
  await page
    .getByRole("button", { name: "Setup, Dota feed needs attention" })
    .waitFor();
  await page.waitForFunction(
    () => window.lastCue?.title === "Game feed unavailable",
  );
  const failure = await page.evaluate(() => window.lastCue);
  assert.match(failure.detail, /other copy of AEGIS/);
  assert(!JSON.stringify(failure).includes("Sensitive"));
  assert(!failure.view);
  // The coach starts reading by itself. Hold it to check the feed alone.
  await setup("Pause shop reading");
  await click("Pair phone");
  await click("Start sharing");
  await visible("Waiting for phone");
  await page.evaluate(() => {
    window.delivery = "synced";
  });
  await visible("Phone synced");
  await page.evaluate(() => {
    window.failure = null;
  });
  await page.waitForFunction(() => window.lastCue?.view?.mode === "Live");
  assert.equal(await page.evaluate(() => window.lastCue.gold), 2756);
  await page.evaluate(() => {
    window.delivery = "offline";
  });
  await page.locator(".share-live", { hasText: "Phone offline" }).waitFor();
  await page.evaluate(() => {
    window.delivery = "synced";
  });
  await visible("Phone synced");
  await click("Close");
  await page
    .getByRole("button", { name: "Setup, Live, shop reading paused" })
    .waitFor();
  await dialog("Phone sharing");
  await click("Stop sharing");
  await click("Close");
  await go("Play");
  await page.evaluate(() => {
    window.delivery = "waiting";
  });
  await page.locator(".mc-hero").waitFor();
  await visible("Shop reading is paused");
  await go("Edit run");
  await gold(2756);
  await page.locator(".mc-owned [title^=Boots]").waitFor();
  assert.equal(await page.evaluate(() => window.calls), 0);
  await click("Resume shop reading");
  await visible("Checking a second frame…");
  assert.equal(await page.evaluate(() => window.lastScanSession), 100);
  assert.equal(await page.locator(".mc-offer").count(), 0);
  await page.waitForFunction(
    () => document.querySelectorAll(".mc-offer").length === 5,
  );
  assert.equal(await input("Pipe of Insight price").inputValue(), "3868");
  assert.equal(await input("Extra life price").inputValue(), "680");
  await visible("Check extra lives before buying.");
  await go("Now");
  await visible("Extra lives?");
  await page
    .getByRole("list", { name: "Shop plan in order" })
    .getByText("Cloak", { exact: true })
    .waitFor();
  await capture("live");
  await go("Edit run");
  await page.waitForFunction(
    () => window.lastCue?.view?.picks?.[0]?.name === "Cloak",
  );
  const panel = await page.evaluate(() => window.lastCue.view);
  assert.equal(panel.remaining, 1829);
  assert.equal(panel.mode, "Live");
  assert.equal(panel.picks[0].cost, 927);
  assert.equal(panel.gear[0].name, "Boots of Speed");
  // The phone gets every step, and none of the catalog's own fields.
  assert.equal(panel.plan.steps[0].name, "Cloak");
  assert.equal(
    panel.plan.steps.reduce((n, s) => n + (s.cost ?? 0), 0) +
      panel.plan.remaining,
    2756,
  );
  assert(!/"entry"|https?:/.test(JSON.stringify(panel.plan)));
  await dialog("Pair phone");
  await click("Start sharing");
  await page.locator(".code svg").waitFor();
  await click("Close");
  await dialog("Phone sharing");
  await click("Stop sharing");
  await visible("Start sharing");
  assert(await page.evaluate(() => window.shareStopped));
  await click("Close");
  await go("Play");
  await click("Set 0 extra lives");
  await page
    .locator(".plan-step[data-state=now]", { hasText: "Extra life" })
    .waitFor();
  await page.evaluate(() => {
    window.frame.gold = 0;
    window.frame.items.slot0.name = "item_power_treads";
  });
  await gold(0);
  await page.locator(".mc-owned [title='Power Treads']").waitFor();
  assert.equal(await page.locator(".mc-owned [title^=Boots]").count(), 0);
  await setScreen("combat");
  await page.waitForFunction(
    () => document.querySelectorAll(".mc-offer").length === 0,
  );
  await page.waitForFunction(() =>
    document
      .querySelector('[aria-label="Next fight"]')
      ?.selectedOptions[0]?.text.includes("Final shop"),
  );
  await go("Edit run");
  await setScreen("empty");
  await input("Next fight").selectOption("wave");
  assert.equal(await input("Next fight").inputValue(), "wave");
  await input("Next fight").selectOption("unknown");
  await setScreen("fuzzy");
  await visible("Use offers");
  // One misread name leaves the other cards comparable. The call is labelled,
  // names the card to check and leaves the doubtful one out of the basket.
  await page.waitForFunction(() => window.lastCue.title.startsWith("Likely: "));
  const doubtful = await page.evaluate(() => window.lastCue);
  assert.match(doubtful.detail, /Not compared: Pipe of Insight\./);
  assert.match(doubtful.speechKey, /Likely: /);
  assert(!JSON.stringify(doubtful.view.picks).includes("Pipe of Insight"));
  assert.equal(
    await page.locator(".mc-offer [title='Pipe of Insight']").count(),
    0,
  );
  await click("Dismiss");
  await page.waitForFunction(
    () => window.lastCue.title === "Watching for offers",
  );
  await page.evaluate(() => {
    window.frame.gold = 1900;
  });
  await gold(1900);
  await setScreen("souvenir");
  await page.waitForFunction(
    () => document.querySelectorAll(".mc-offer").length === 3,
  );
  await page.locator(".mc-offer [title='Warped Saw']").waitFor();
  await setScreen("combat");
  await visible("Watching for offers");
  await page.waitForFunction(
    () => window.lastCue.title === "Watching for offers",
  );
  assert.equal(await page.locator(".mc-offer").count(), 0);
  assert.equal(
    await page.getByText("Choose the souvenirs on screen").count(),
    0,
  );
  assert.equal(await page.evaluate(() => window.lastCue.speechKey), undefined);
  await setScreen("souvenir");
  await page.locator(".mc-offer [title='Warped Saw']").waitFor();
  await setup("Pause shop reading");
  await setScreen("shop");
  await input("Shop screenshot").setInputFiles("scripts/vision-shop.png");
  await visible("Review screenshot");
  assert.equal(await page.locator(".mc-offer").count(), 3);
  await capture("scan");
  for (const w of [1024, 800, 390, 320]) {
    await page.setViewportSize({ width: w, height: 900 });
    assert(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1),
      "overflow at " + w,
    );
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  await click("Use offers");
  await input("Force Staff price").waitFor();
  await page.evaluate(() => {
    window.stale = true;
  });
  await visible("Waiting for live data");
  await page.waitForFunction(
    () => window.lastCue.title === "Waiting for live data",
  );
  const paused = await page.evaluate(() => window.lastCue);
  assert.equal(paused.view.mode, "Paused");
  assert.equal(paused.view.picks.length, 0);
  assert.equal(paused.view.hasGold, false);
  assert.equal(paused.gold, 0);
  await page.evaluate(() => {
    window.failure = "Cannot open the telemetry database (private path).";
  });
  await page.waitForFunction(
    () => window.lastCue.title === "Game feed unavailable",
  );
  const issue = await page.evaluate(() => window.lastCue);
  assert(!JSON.stringify(issue).includes("private path"));
  assert.equal(issue.view.mode, "Paused");
  await page.evaluate(() => {
    window.failure = null;
  });
  await setup("Pause live sync");
  await visible("Live sync is paused");
  await click("Pick a hero");
  await click("Hoodwink");
  await input("Gold available").fill("777");
  await page.evaluate(() => {
    window.stale = false;
  });
  await click("Back to live");
  await gold(1900);
  await go("Edit run");
  await page.evaluate(() => {
    window.session++;
    window.frame.map.matchid = "816";
    window.frame.gold = 50;
    window.frame.items = {};
    window.frame.emptyItemSlots = [];
  });
  await gold(50);
  assert.equal(await page.locator(".mc-owned [title]").count(), 0);
  await setup("Pause live sync");
  await click("Continue planning Hoodwink");
  await gold(777);
  const legacy = {
    hero: "Marci",
    source: "Manual fixture",
    outcome: "Loss",
    damage: "11",
    boss: "",
    kills: "",
    deaths: "1",
    taken: "",
    notes: "Keep this run",
  };
  await page.evaluate(
    (row) => localStorage.setItem("runs", JSON.stringify([row])),
    legacy,
  );
  await go("Review");
  await visible("Reviewed fixture");
  await visible("Manual fixture");
  const journal = page.locator(".history article");
  assert.equal(await journal.count(), 2);
  const remove = async () => {
    await click("Delete runs");
    await journal
      .filter({ hasText: "Reviewed fixture" })
      .locator(".run-row")
      .click();
    await click("Delete 1");
    await click("Delete 1 run");
  };
  await remove();
  await click("Undo");
  await visible("Reviewed fixture");
  await remove();
  await go("Play");
  await page.evaluate(() => {
    window.nextBatch = true;
  });
  await go("Review");
  await visible("Another fixture");
  const rows = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("runs")),
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, "sample-2");
  assert.deepEqual(rows[1], legacy);
  assert.deepEqual(errors, []);
  console.log(
    "Passed live GSI switching, manual draft isolation, empty slots, gold, stale data, two-frame OCR, offer clearance, review and import.",
  );
} finally {
  await browser.close();
  await server.close();
}
