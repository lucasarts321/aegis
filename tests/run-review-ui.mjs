// The shop review of a finished run in the production UI. The shops come from
// a replayed recording. Optional argument: folder for pictures.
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
const endings = read("tests/run-endings.json").filter(
  (e, i, all) => all.findIndex((x) => x.matchId === e.matchId) === i,
);
const win = endings.find((e) => /venomancer/.test(e.data.hero.name));
const shops = [
  {
    session: win.session,
    match: win.matchId,
    hero: "Venomancer",
    at: win.end,
    boards: read("tests/run-review.json"),
  },
];
const port = 4397;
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
      ({ catalog, endings, shops }) => {
        window.isTauri = true;
        localStorage.runs = "[]";
        localStorage.runShops = JSON.stringify(shops);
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
      { catalog, endings, shops },
    );
    await page.goto("http://127.0.0.1:" + port);
    await navigator(page).go("Review");
    const row = page.locator(".history article", { hasText: "Venomancer" });
    await row.first().locator(".run-row").click();
    const review = row.first().locator(".run-review");
    await review.getByText("Shop review").waitFor();
    const calls = review.locator("li");
    const n = await calls.count();
    assert(n > 0 && n <= 3);
    for (const label of ["Aegis said", "You did", "Next time"])
      assert.equal(await review.getByText(label, { exact: true }).count(), n);
    assert.doesNotMatch(
      await review.innerText(),
      /undefined|NaN|unread card|\/item\//,
    );
    // Nothing runs off the side.
    assert.equal(
      await review.evaluate((e) => e.scrollWidth > e.clientWidth + 1),
      false,
    );
    // Runs played before shops were kept don't show an empty review.
    const other = page.locator(".history article", {
      hasNotText: "Venomancer",
    });
    await other.first().locator(".run-row").click();
    await other.first().locator(".run-detail").waitFor();
    assert.equal(await other.first().locator(".run-review").count(), 0);
    if (out) {
      await row.first().locator(".run-row").click();
      await review.waitFor();
      await page.waitForTimeout(500);
      await row.first().screenshot({ path: out + "/review-" + name + ".png" });
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("Shop review passed · wide and narrow, runs without shops");
} finally {
  await browser.close();
  await server.close();
}
