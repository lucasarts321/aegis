// Every way a run can end, in the production UI: a normal ending, Continue
// pressed at once, a disconnect, and Aegis closed before the scoreboard. Uses
// the last records Dota sent for real matches. Dota itself is mocked.
// Optional argument: folder for pictures.
import { chromium } from "playwright-core";
import { navigator } from "./nav.mjs";
import { preview } from "vite";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const catalog = ["midway", "dota"].flatMap((collection) =>
  read("reference/" + collection + "/catalog.json").map((e) => ({
    ...e,
    collection,
  })),
);
const endings = read("tests/run-endings.json");
const board = read("tests/scoreboard.json");
const names = { venomancer: "VENOMANCER", spirit_breaker: "", hoodwink: "" };
// The real scoreboard with this match and hero written over Hoodwink's.
function boardFor(match, hero) {
  return {
    ...board,
    preview: "",
    words: board.words.map((w) =>
      w.text === "9000000815"
        ? { ...w, text: match }
        : w.text === "HOODWINK" && names[hero]
          ? { ...w, text: names[hero] }
          : w,
    ),
  };
}
const server = await preview({
  preview: { host: "127.0.0.1", port: 4392, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
async function scenario(ending, run) {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const hero = ending.data.hero.name.replace("npc_dota_hero_", "");
  await page.addInitScript(
    ({ catalog, ending, board }) => {
      window.isTauri = true;
      const saved = JSON.parse(sessionStorage.mock ?? "{}");
      window.scene = saved.scene ?? "live";
      window.session = saved.session ?? ending.session;
      window.rows = saved.rows ?? [];
      window.relics = saved.relics ?? [];
      window.addEventListener("pagehide", () => {
        const { scene, session, rows, relics } = window;
        sessionStorage.mock = JSON.stringify({ scene, session, rows, relics });
      });
      localStorage.runs ??= "[]";
      const map = (state) => ({
        ...ending.data.map,
        win_team: state === "POST_GAME" ? ending.data.map.win_team : "none",
        game_state: "DOTA_GAMERULES_STATE_" + state,
      });
      const frame = (state) => ({
        ...ending.data,
        map: map(state),
        abilities: Object.fromEntries(
          window.relics.map((name, i) => ["ability" + i, { name }]),
        ),
      });
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "reviewed_runs") return [];
          if (cmd === "finished_runs") return window.rows;
          if (cmd === "gsi_live")
            return {
              enabled: true,
              session: window.session,
              last: window.scene === "lost" ? Date.now() - 30000 : Date.now(),
              error: null,
              live:
                window.scene === "live" || window.scene === "lost"
                  ? frame("GAME_IN_PROGRESS")
                  : window.scene === "banner"
                    ? frame("POST_GAME")
                    : { map: {}, hero: {}, player: {} },
              review: { session: window.session, state: "Idle", frames: 0 },
            };
          if (cmd === "scan_dota") {
            if (window.busy-- > 0) throw "A scan is already in progress.";
            return window.scene === "score"
              ? board
              : { width: 3440, height: 1440, preview: "", words: [] };
          }
        },
      };
    },
    { catalog, ending, board: boardFor(ending.matchId, hero) },
  );
  await page.goto("http://127.0.0.1:4392");
  await page.locator(".mc-hero").waitFor();
  const relic = async (...list) => {
    await page.evaluate(
      (list) => (window.relics = list),
      list.map((name) => "dark_carnival_relic_" + name),
    );
    await page.waitForFunction(
      (n) =>
        JSON.parse(localStorage.runDetails ?? "[]")[0]?.souvenirs.length === n,
      list.length,
    );
  };
  const set = (patch) =>
    page.evaluate((patch) => Object.assign(window, patch), patch);
  const { go } = navigator(page);
  const row = page.locator(".history article").first();
  await run({ page, relic, set, go, row });
  assert.deepEqual(errors, []);
  await page.close();
}
const arts = (row, kind) =>
  row.locator(`.run-row [data-kind="${kind}"] .art`).count();
const complete = async (row, result, items) => {
  await row.getByText("1,140,620", { exact: true }).first().waitFor();
  assert.equal(
    (await row.locator(".run-result").innerText()).trim().toLowerCase(),
    result,
  );
  assert.equal(await arts(row, "souvenirs"), 2);
  assert.equal(await row.locator(".run-row .art.first").count(), 1);
  assert.equal(await arts(row, "items"), items);
  assert.equal(await row.locator(".run-gap").count(), 0, "nothing missing");
};
try {
  const [win, , , loss] = endings;
  await Promise.all([
    // Win: the last shop scan is still running when the match ends.
    scenario(win, async ({ page, relic, set, go, row }) => {
      await relic("serpent_locket");
      await relic("serpent_locket", "nesting_urn");
      await set({ scene: "banner", rows: [win], busy: 3 });
      await page.getByText(/Press Continue in Dota/).waitFor();
      await set({ scene: "menu" });
      await set({ scene: "score" });
      await page.getByLabel("Final counts").waitFor();
      await go("Review");
      await complete(row, "win", 6);
      await row.locator(".run-row").click();
      await row.getByText("First souvenir").waitFor();
      const first = row.locator(".run-chip", { hasText: "First souvenir" });
      assert.match(await first.innerText(), /Serpent Locket/);
      if (out) {
        await page.waitForTimeout(400);
        await page.screenshot({ path: out + "/run-open.png" });
      }
    }),
    // Loss: Aegis closes right at the end and opens again on the scoreboard.
    scenario(loss, async ({ page, relic, set, go, row }) => {
      const now = { ...loss, start: Date.now() - 3e6, end: Date.now() };
      await relic("seed_repeater");
      await relic("seed_repeater", "nesting_urn");
      await set({ scene: "menu", rows: [now] });
      await page.reload();
      await go("Review");
      await row.getByText("Missing: final counts").waitFor();
      // Shop reading is remembered, so it is on again after the restart.
      await set({ scene: "score" });
      await go("Review");
      await complete(row, "loss", 6);
    }),
    // Continue before Dota's end-of-match packet: no result ever arrives.
    scenario(win, async ({ page, relic, set, go, row }) => {
      await relic("serpent_locket");
      await relic("serpent_locket", "nesting_urn");
      await page.evaluate(() => {
        const rows = JSON.parse(localStorage.runDetails);
        rows[0].start -= 30 * 60_000;
        localStorage.runDetails = JSON.stringify(rows);
      });
      await set({ scene: "score" });
      await page.waitForFunction(() => localStorage.scoreboards);
      await go("Review");
      await row.getByText("Missing: result").waitFor();
      await row.getByText("1,140,620", { exact: true }).first().waitFor();
      assert.equal(await arts(row, "souvenirs"), 2);
      assert.equal(await arts(row, "items"), 6);
      await row.locator(".run-row").click();
      await row.getByText(/closed before the result came in/).waitFor();
      await row.getByRole("button", { name: "Edit run" }).click();
      await page.locator("select[name=outcome]").selectOption("Win");
      await page.getByRole("button", { name: "Save changes" }).click();
      await complete(row, "win", 6);
      // Dota's own record arriving later does not add the run twice.
      await set({ rows: [win] });
      await go("Play");
      await go("Review");
      await complete(row, "win", 6);
      assert.equal(await page.locator(".history article").count(), 1);
    }),
    // A disconnect: the feed stops, then the match returns as a new session.
    scenario(loss, async ({ page, relic, set, go, row }) => {
      await relic("seed_repeater");
      await set({ scene: "lost" });
      await page.waitForTimeout(1200);
      await set({ relics: [] });
      await set({ scene: "live", session: loss.session + 5000 });
      await page.waitForTimeout(1200);
      await relic("nesting_urn", "seed_repeater");
      await set({
        scene: "banner",
        rows: [{ ...loss, session: loss.session + 5000 }],
      });
      await page.getByText(/Press Continue in Dota/).waitFor();
      await set({ scene: "score" });
      await page.getByLabel("Final counts").waitFor();
      await go("Review");
      await complete(row, "loss", 6);
      await row.locator(".run-row").click();
      const first = row.locator(".run-chip", { hasText: "First souvenir" });
      assert.match(await first.innerText(), /Seed Repeater/);
    }),
  ]);
  console.log(
    "Run endings passed · normal win, closed after a loss, instant Continue, disconnect",
  );
} finally {
  await browser.close();
  await server.close();
}
