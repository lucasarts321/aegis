// The pick screen on the PC and the phone's cue, fed with a real draft.
// Optional argument: folder for pictures.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { scan } from "./draft-frames.mjs";

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const server = await preview({
  preview: { host: "127.0.0.1", port: 4417, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(
    ({ catalog, scan }) => {
      window.isTauri = true;
      window.notes = [];
      window.scans = 0;
      window.session = 7;
      // Without this, Review shows an example win.
      localStorage.runs ??= "[]";
      window.state = "WAIT_FOR_PLAYERS_TO_LOAD";
      window.hero = { id: 0 };
      localStorage.heroesWon ??= JSON.stringify([
        "Legion Commander",
        "Dawnbreaker",
        "Hoodwink",
      ]);
      localStorage.celebratedHeroes ??= localStorage.heroesWon;
      window.__TAURI_INTERNALS__ = {
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { windowLabel: "main", label: "main" },
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:app|version") return "1.15.1";
          if (cmd === "update_status")
            return { installed: true, version: null };
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "finished_runs" || cmd === "reviewed_runs") return [];
          if (cmd === "gsi_live")
            return {
              enabled: true,
              session: window.session,
              last: Date.now(),
              error: null,
              live: {
                map: {
                  name: "camp",
                  matchid: "9160529836",
                  game_state: "DOTA_GAMERULES_STATE_" + window.state,
                },
                hero: window.hero,
                gold: 50,
              },
            };
          if (cmd === "scan_dota") {
            window.scans++;
            if (window.blind) throw "Waiting for Dota 2 in the foreground.";
            return { ...scan, captured: window.scans };
          }
          if (cmd === "reading_note") return window.notes.push(args.note);
          if (cmd === "phone_update") window.cue = args.cue;
        },
      };
    },
    { catalog, scan: await scan("picking") },
  );
  await page.goto("http://127.0.0.1:4417");
  const h1 = page.locator(".next-hero h1");
  await h1.waitFor();
  assert.equal(await page.locator(".draft").count(), 0);
  assert.equal(await page.evaluate(() => window.scans), 0);

  // Picking starts. Nothing is pressed.
  await page.evaluate(() => (window.state = "HERO_SELECTION"));
  await page.getByText("Picked by your team: Spirit Breaker, Lina.").waitFor();
  const name = await h1.textContent();
  assert.equal(name, "Timbersaw");
  assert.equal(await page.locator(".draft button").count(), 0);
  await page.getByText("You still need this win.").waitFor();
  await page.waitForFunction(
    () => window.cue?.view?.home?.draft?.others.length === 2,
  );
  const cue = await page.evaluate(() => window.cue);
  assert.equal(cue.title, "Pick Timbersaw");
  assert(
    cue.view.home.draft.others.some((o) => /already won/.test(o.note)),
    "the much safer finished hero is named",
  );
  const note = await page.evaluate(() => window.notes);
  assert.deepEqual(
    note.map((n) => [n.kind, n.status]),
    [["draft", "read"]],
  );
  for (const width of [1920, 1360, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "overflows at " + width,
    );
    if (out) {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/draft-${width}.png` });
    }
  }
  await page.setViewportSize({ width: 1360, height: 900 });

  // The player takes something else.
  await page.evaluate(() => {
    window.state = "STRATEGY_TIME";
    window.hero = { id: 2, name: "npc_dota_hero_axe" };
  });
  await page.getByText("Your hero", { exact: true }).waitFor();
  assert.equal(await h1.textContent(), "Axe");
  assert.equal(await page.locator(".next-first li").count(), 3);
  await page.waitForFunction(() => window.cue.title === "Axe");
  if (out) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: out + "/picked.png" });
    writeFileSync(out + "/cue.json", JSON.stringify(cue));
  }
  const scans = await page.evaluate(() => window.scans);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.scans), scans, "stops reading");

  // The match starts and the coach takes over.
  await page.evaluate(() => (window.state = "GAME_IN_PROGRESS"));
  await page.locator(".draft").waitFor({ state: "detached" });
  await page.waitForFunction(() => window.scans > 6);

  // A second match, with Dota behind another window: padlocks are remembered.
  await page.evaluate(() => {
    window.blind = true;
    window.session = 8;
    window.state = "HERO_SELECTION";
    window.hero = { id: 0 };
  });
  await page
    .getByText("Reading the pick screen. Keep Dota in front.")
    .waitFor();
  assert.equal(await h1.textContent(), "Timbersaw");
  // The home card doesn't suggest a hero with a padlock either.
  await page.evaluate(() => (window.state = "WAIT_FOR_PLAYERS_TO_LOAD"));
  const locked = await page.evaluate(() =>
    JSON.parse(localStorage.heroesLocked),
  );
  assert.equal(locked.length, 12);
  for (let i = 0; i < 6; i++) {
    await page.reload();
    await h1.waitFor();
    assert(!locked.includes(await h1.textContent()));
  }
  assert.deepEqual(errors, []);
  console.log("Draft passed · real pick screen, five widths, picked, blind");
} finally {
  await browser.close();
  await server.close();
}
