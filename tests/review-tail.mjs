import { navigator } from "./nav.mjs";
// Exercise the production UI with mock native commands. No Dota capture,
// review folders or real GSI sessions are created by this test.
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
  preview: { host: "127.0.0.1", port: 4389, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
async function check(scenario) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.clock.install();
    await page.addInitScript(
      ({ catalog, scenario }) => {
        window.isTauri = true;
        let playing = true;
        let frames = 0;
        let session = 108;
        let matchid = "815";
        window.events = 0;
        window.tail = [];
        window.liveScans = 0;
        window.ended = false;
        addEventListener("aegis:postgame", () => window.events++);
        window.__TAURI_INTERNALS__ = {
          invoke: async (cmd, args) => {
            if (cmd === "reference_catalog") return catalog;
            if (cmd === "reference_image") return "/reference/" + args.path;
            if (cmd === "gsi_live") {
              if (window.ended) playing = false;
              if (!playing && scenario === "new match") matchid = "816";
              if (!playing && scenario === "new session") session = 109;
              const live = {
                map: {
                  name: "camp",
                  matchid,
                  game_state: playing
                    ? "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS"
                    : "DOTA_GAMERULES_STATE_POST_GAME",
                },
                hero: { name: "npc_dota_hero_dawnbreaker" },
                gold: 2000,
              };
              return {
                enabled: true,
                session,
                last: Date.now() - (window.stale ? 11000 : 0),
                live: window.cleanup ? {} : live,
                error: null,
                review:
                  scenario === "normal" || window.disabled
                    ? undefined
                    : {
                        session: frames ? 108 : 0,
                        state: frames ? "Recording" : "Armed",
                        frames,
                      },
              };
            }
            if (cmd === "scan_dota") {
              if (playing) window.liveScans++;
              // The scoreboard reader may look at the menu. It never records.
              else if (!args.reviewSession)
                return { width: 3440, height: 1440, preview: "", words: [] };
              else
                window.tail.push({
                  session: args.reviewSession,
                  at: performance.now(),
                });
              if (scenario !== "unarmed" && args.reviewSession === 108)
                frames++;
              // Nothing in the live shop. Accessing OCR for a results scan
              // would be a regression even when no offers were recognized.
              if (!playing)
                return new Proxy(
                  {},
                  {
                    get(_, key) {
                      if (key === "then") return undefined;
                      window.analyzedResults = true;
                      throw Error("Results entered offer recognition");
                    },
                  },
                );
              return { width: 3440, height: 1440, preview: "", words: [] };
            }
          },
        };
      },
      { catalog, scenario },
    );
    await page.goto("http://127.0.0.1:4389");
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.locator(".mc-hero").waitFor();
    const { setup } = navigator(page);
    await page.waitForFunction(() => window.liveScans > 0);
    await page.evaluate(() => {
      window.ended = true;
    });
    await page.waitForFunction(() => window.events === 1);
    const saved = () => page.evaluate(() => window.tail);
    if (["normal", "unarmed", "new session", "new match"].includes(scenario)) {
      await page.clock.fastForward(2500);
      assert.deepEqual(await saved(), [], scenario);
    } else {
      await page.getByText("Saving results", { exact: true }).waitFor();
      await page.waitForFunction(() => window.tail.length > 0);
      if (scenario === "cap") {
        await page.waitForFunction(() => window.tail.length >= 2);
        const before = await saved();
        assert(before[1].at - before[0].at >= 980);
        assert(before.every((row) => row.session === 108));
        await page.clock.fastForward(13000);
        await page.getByText("Match ended", { exact: true }).waitFor();
        assert.deepEqual(await saved(), before);
      } else {
        if (scenario === "stop") {
          await setup("Pause shop reading");
          await setup("Resume shop reading");
        } else
          await page.evaluate((key) => {
            window[key] = true;
          }, scenario);
        const before = await saved();
        await page.clock.runFor(2400);
        assert.deepEqual(await saved(), before, scenario);
      }
    }
    assert.equal(await page.evaluate(() => window.events), 1);
    assert.equal(await page.evaluate(() => !!window.analyzedResults), false);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
try {
  for (const group of [
    ["cap", "stop", "cleanup"],
    ["stale", "disabled", "normal"],
    ["unarmed", "new match", "new session"],
  ])
    await Promise.all(group.map(check));
  console.log(
    "Post-game review passed · 12-second cap, rate, stop, stale, cleanup, review state, session, match, journal and OCR isolation",
  );
} finally {
  await browser.close();
  await server.close();
}
