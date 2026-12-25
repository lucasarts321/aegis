// A whole match end in the production UI: live play, the Victory banner, the
// menu, then a real scoreboard. Dota, capture and the phone are mocked.
import { chromium } from "playwright-core";
import { navigator } from "./nav.mjs";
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
const board = read("tests/scoreboard.json");
const server = await preview({
  preview: { host: "127.0.0.1", port: 4391, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(
    ({ catalog, board }) => {
      window.isTauri = true;
      window.scene = "live";
      window.scans = [];
      const id = "9000000815";
      const blank = { width: 3440, height: 1440, preview: "", words: [] };
      const ended = (matchId) => ({
        session: 108,
        start: 1797896668899,
        end: 1797899711844,
        matchId,
        data: {
          map: {
            matchid: matchId,
            name: "camp",
            game_state: "DOTA_GAMERULES_STATE_POST_GAME",
            clock_time: 2953,
            win_team: "radiant",
          },
          hero: { name: "npc_dota_hero_hoodwink", level: 26 },
          player: { deaths: 9 },
          items: {},
        },
      });
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "reviewed_runs") return [];
          if (cmd === "finished_runs")
            return window.scene === "live" ? [] : [ended(id)];
          if (cmd === "phone_update") window.cue = args.cue;
          if (cmd === "gsi_live") {
            const menu = window.scene === "menu" || window.scene === "score";
            return {
              enabled: true,
              session: 108,
              last: Date.now(),
              error: null,
              live: menu
                ? { map: {}, hero: {}, player: {} }
                : {
                    map: {
                      name: "camp",
                      matchid: id,
                      game_state:
                        "DOTA_GAMERULES_STATE_" +
                        (window.scene === "live"
                          ? "GAME_IN_PROGRESS"
                          : "POST_GAME"),
                    },
                    hero: { name: "npc_dota_hero_hoodwink" },
                    gold: 2000,
                  },
              review: { session: 108, state: "Recording", frames: 4 },
            };
          }
          if (cmd === "scan_dota") {
            window.scans.push([window.scene, args.reviewSession]);
            // The last shop scan is often still running when a match ends.
            if (
              window.scene === "banner" &&
              window.scans.filter((s) => s[0] === "banner").length < 3
            )
              throw "A scan is already in progress.";
            return window.scene === "score" ? { ...board, preview: "" } : blank;
          }
        },
      };
    },
    { catalog, board },
  );
  const scene = (name) => page.evaluate((s) => (window.scene = s), name);
  const scans = (name) =>
    page.evaluate((n) => window.scans.filter((s) => s[0] === n), name);
  await page.goto("http://127.0.0.1:4391");
  await page.locator(".mc-hero").waitFor();
  await page.waitForFunction(() => window.scans.length > 1);

  // The recorder survives a busy scanner instead of giving up on the results.
  await scene("banner");
  await page.getByText(/Press Continue in Dota/).waitFor();
  await page.waitForFunction(
    () => window.scans.filter((s) => s[0] === "banner").length >= 5,
  );

  // The menu is looked at but never recorded.
  await scene("menu");
  await page.waitForTimeout(2600);
  const menu = await scans("menu");
  assert.ok(menu.length >= 1);
  assert.ok(menu.slice(1).every((s) => s[1] === 0));

  await scene("score");
  const counts = page.getByLabel("Final counts");
  await counts.waitFor();
  assert.deepEqual(await counts.locator("dd").allTextContents(), [
    "1,140,620",
    "65,972",
    "971",
    "55,085",
  ]);
  const seen = await scans("score");
  assert.deepEqual(
    seen.map((s) => s[1]),
    [0, 108],
  );
  await page.waitForFunction(() => window.cue.view.counts?.length === 4);
  if (process.argv[2])
    await page.screenshot({ path: process.argv[2] + "/final-counts.png" });
  await page.waitForTimeout(1500);
  assert.equal((await scans("score")).length, 2, "It stops once it has them");

  const { go } = navigator(page);
  await go("Review");
  const card = page.locator(".history article").first();
  await card.getByText("1,140,620", { exact: true }).waitFor();
  await card.locator(".run-row").click();
  assert.deepEqual(await card.locator(".numbers b").allTextContents(), [
    "1,140,620",
    "65,972",
    "971",
    "9",
    "55,085",
  ]);
  assert.equal(await card.getByText(/final counts are missing/).count(), 0);

  // A run from before this version can be filled from the same screen.
  await page.evaluate(() => {
    localStorage.removeItem("scoreboards");
    window.scene = "menu";
  });
  await page.addInitScript(() => (window.scene = "menu"));
  await page.reload();
  await go("Review");
  await card
    .getByText("Missing: final counts, souvenirs, final items")
    .waitFor();
  await card.locator(".run-row").click();
  if (process.argv[2])
    await page.screenshot({ path: process.argv[2] + "/missing-counts.png" });
  await card.getByRole("button", { name: "Read scoreboard" }).click();
  await card.getByText(/Looking for this scoreboard/).waitFor();
  for (const width of [800, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Review " + width,
    );
  }
  await scene("score");
  await card.locator(".numbers").getByText("1,140,620").waitFor();
  assert.ok((await scans("score")).every((s) => s[1] === 0));
  assert.deepEqual(errors, []);
  console.log(
    "Final counts passed · busy recorder, menu privacy, Play, phone, Review, older run, three widths",
  );
} finally {
  await browser.close();
  await server.close();
}
