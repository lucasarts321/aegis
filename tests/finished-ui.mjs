import { navigator } from "./nav.mjs";
// Optional arguments: native fixture output, reviewed-runs file, preview file.
// Neither the test nor the Playwright profile writes back into the real journal.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const catalog = ["midway", "dota"].flatMap((collection) =>
  json("reference/" + collection + "/catalog.json").map((row) => ({
    ...row,
    collection,
  })),
);
function end(id, hero, score) {
  return {
    session: 100,
    start: 1735000100000,
    end: 1735001100000,
    matchId: id,
    data: {
      map: {
        matchid: id,
        name: "camp",
        game_state: "DOTA_GAMERULES_STATE_POST_GAME",
        clock_time: 1209,
        win_team: "dire",
      },
      hero: { name: "npc_dota_hero_" + hero, level: 11 },
      player: { deaths: score },
      gold: 886,
      items: { slot4: { name: "item_pipe" } },
    },
  };
}
const results = process.argv[2]
  ? json(process.argv[2])
  : [end("101", "dawnbreaker", 9), end("102", "hoodwink", 9)];
const reviews = process.argv[3]
  ? json(process.argv[3])
  : [
      {
        id: "midway-101",
        matchId: "101",
        hero: "Dawnbreaker",
        source: "GSI + recording",
        outcome: "Loss",
        deaths: "9",
        damage: "",
        kills: "",
        boss: "",
        taken: "",
        notes: "Gleaming Hammer, Old Pebble. Pipe of Insight.",
      },
      {
        id: "legacy-score",
        matchId: "102",
        hero: "Hoodwink",
        source: "Verified scoreboard",
        outcome: "Loss",
        deaths: "9",
        damage: "1140620",
        boss: "65972",
        taken: "55085",
        kills: "971",
        notes: "Seed Repeater.",
      },
    ];
const next = end("103", "axe", 0);
next.data.map.win_team = "radiant";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4357, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 990 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4500);
  await p.addInitScript(
    ({ catalog, reviews, results }) => {
      window.isTauri = true;
      if (!localStorage.getItem("runs")) {
        const legacy = { ...reviews.find((x) => x.hero === "Hoodwink") };
        delete legacy.matchId;
        localStorage.setItem("runs", JSON.stringify([legacy]));
      }
      window.rows = results;
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "reviewed_runs") return reviews;
          if (cmd === "finished_runs") return window.rows;
          if (cmd === "gsi_live")
            return {
              enabled: true,
              session: 0,
              last: 0,
              live: null,
              error: null,
            };
        },
      };
    },
    { catalog, reviews, results },
  );
  const click = (label, inScope = p) =>
    inScope.getByRole("button", { name: label, exact: true }).click();
  const rows = p.locator(".history article");
  const card = (hero) =>
    rows.filter({ has: p.locator(".run-title b", { hasText: hero }) });
  const open = (hero) => card(hero).locator(".run-row").click();
  const remove = async (...heroes) => {
    await click("Delete runs");
    for (const hero of heroes) await open(hero);
    await click("Delete " + heroes.length);
    const count = heroes.length + (heroes.length === 1 ? " run" : " runs");
    await click("Delete " + count, p.getByRole("dialog"));
  };
  await p.goto("http://127.0.0.1:4357");
  const { go } = navigator(p);
  await go("Review");
  await card("Dawnbreaker").waitFor();
  await card("Hoodwink").getByText("1,140,620", { exact: true }).waitFor();
  assert.equal(await rows.count(), 2);
  await open("Dawnbreaker");
  assert.match(await card("Dawnbreaker").innerText(), /Gleaming Hammer/);
  assert.deepEqual(
    await card("Dawnbreaker").locator(".numbers b").allTextContents(),
    ["—", "—", "—", "9", "—"],
  );
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(120);
  if (process.argv[4])
    await p.screenshot({ path: process.argv[4], fullPage: true });
  for (const width of [800, 390, 320, 1360]) {
    await p.setViewportSize({ width, height: 900 });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Runs " + width,
    );
  }
  // A new game ends while the journal stays open.
  await p.evaluate((next) => {
    window.rows.unshift(next);
    window.dispatchEvent(new Event("aegis:postgame"));
  }, next);
  const axe = card("Axe");
  await axe.getByText("Win", { exact: true }).waitFor();
  assert.equal(await rows.count(), 3);
  // The dialog names the green check a deleted win takes with it.
  await click("Delete runs");
  await open("Axe");
  await click("Delete 1");
  await p.getByText("Axe will lose its green check").waitFor();
  await click("Keep");
  await click("Cancel");
  await remove("Axe", "Dawnbreaker");
  await axe.waitFor({ state: "hidden" });
  assert.equal(await rows.count(), 1);
  await click("Undo");
  await axe.waitFor();
  await card("Dawnbreaker").waitFor();
  assert.equal(await rows.count(), 3);
  await open("Axe");
  await click("Edit run", axe);
  await p.getByLabel("Damage", { exact: true }).fill("42001");
  await click("Save changes");
  await go("Play");
  await go("Review");
  await axe.getByText("42,001", { exact: true }).first().waitFor();
  assert.equal(await rows.count(), 3);
  await remove("Hoodwink");
  await go("Play");
  await go("Review");
  await p.waitForTimeout(200);
  assert.equal(await rows.count(), 2);
  assert.equal(await card("Hoodwink").count(), 0);
  await p.reload();
  await go("Review");
  await axe.waitFor();
  assert.equal(await card("Hoodwink").count(), 0, "gone after a restart");
  assert.deepEqual(errors, []);
  console.log(
    "Runs passed · reviewed score, telemetry, legacy dedup, GSI refresh, edit, undo, removal, four widths",
  );
} finally {
  await browser.close();
  await server.close();
}
