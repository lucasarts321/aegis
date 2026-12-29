// The damage comparison of finished runs in the production UI.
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
const id = (hero) =>
  endings.find((e) => e.data.hero.name.endsWith(hero)).matchId;
const counts = { kills: "971", taken: "55085" };
const scoreboards = {
  [id("hoodwink")]: { damage: "1140620", boss: "65972", ...counts },
  [id("dawnbreaker")]: { damage: "150000", boss: "4000", ...counts },
  [id("venomancer")]: { damage: "900000", boss: "50000", ...counts },
};
const port = 4398;
const server = await preview({
  preview: { host: "127.0.0.1", port, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [name, width] of [
    ["wide", 1360],
    ["narrow", 760],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 1000 },
      deviceScaleFactor: out ? 2 : 1,
    });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(
      ({ catalog, endings, scoreboards }) => {
        window.isTauri = true;
        localStorage.runs = "[]";
        localStorage.scoreboards = JSON.stringify(scoreboards);
        window.__TAURI_INTERNALS__ = {
          invoke: async (cmd, args) => {
            if (cmd === "reference_catalog") return catalog;
            if (cmd === "reference_image") return "/reference/" + args.path;
            if (cmd === "reviewed_runs") return [];
            if (cmd === "finished_runs") return endings;
            if (cmd === "gsi_live")
              return {
                enabled: true,
                session: 0,
                last: 0,
                error: null,
                live: null,
              };
          },
        };
      },
      { catalog, endings, scoreboards },
    );
    await page.goto("http://127.0.0.1:" + port);
    await navigator(page).go("Review");
    const open = async (hero) => {
      const row = page.locator(".history article", { hasText: hero }).first();
      await row.locator(".run-row").click();
      await row.locator(".run-detail").waitFor();
      return row;
    };
    const lost = (await open("Hoodwink")).locator(".run-damage");
    const text = await lost.innerText();
    assert.match(text, /1,140,620/);
    assert.match(text, /lost at the last boss about/);
    assert.match(text, /didn’t finish the last boss/);
    assert.doesNotMatch(text, /undefined|NaN/);
    assert.equal(
      await lost.evaluate((e) => e.scrollWidth > e.clientWidth + 1),
      false,
    );
    if (out) await lost.screenshot({ path: out + "/damage-" + name + ".png" });
    const won = (await open("Venomancer")).locator(".run-damage");
    assert.doesNotMatch(await won.innerText(), /didn’t finish|lost at/);
    // A run that ended early isn't compared.
    assert.equal(
      await (await open("Dawnbreaker")).locator(".run-damage").count(),
      0,
    );
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("ok");
} finally {
  await browser.close();
  await server.close();
}
