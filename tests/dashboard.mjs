import { navigator } from "./nav.mjs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const catalog = JSON.parse(readFileSync("reference/dota/catalog.json", "utf8"))
  .filter((e) =>
    [
      "dawnbreaker",
      "cloak",
      "force_staff",
      "ring_of_tarrasque",
      "moon_shard",
    ].includes(e.key),
  )
  .map((e) => ({ ...e, collection: "dota" }));
const images = Object.fromEntries(
  catalog.map((e) => [
    e.path,
    "data:image/png;base64," + readFileSync("reference/" + e.path, "base64"),
  ]),
);
const server = await preview({
  preview: { host: "127.0.0.1", port: 4307, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(
    ({ catalog, images }) => {
      window.isTauri = true;
      const t = Date.now() - 390000;
      let enabled = true,
        days = 0;
      const live = {
        hero: { name: "npc_dota_hero_dawnbreaker", level: 22, health: 2750 },
        map: { matchid: "1274425" },
        gold: 1149,
        items: {
          slot0: { name: "item_dc_cloak" },
          slot1: { name: "item_force_staff" },
          slot2: { name: "item_ring_of_tarrasque" },
          slot3: { name: "Moon Shard" },
        },
      };
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return images[args.path];
          if (cmd === "gsi_enable") {
            enabled = args.enabled;
            return;
          }
          if (cmd === "gsi_retention") {
            days = args.days;
            return;
          }
          if (cmd !== "gsi_report") return;
          const session = args.selected ?? t;
          return {
            enabled,
            last: Date.now(),
            live,
            session,
            sessions: [t, t - 5000000],
            error: null,
            more: !args.before,
            rows: [
              {
                id: args.before ? 1 : 2,
                ms: t,
                data: {
                  ...live,
                  gold: args.before ? 2756 : 1829,
                  items: {
                    ...live.items,
                    slot4: { name: "item_dc_unknown_relic" },
                  },
                },
              },
            ],
            summary: {
              start: session,
              end: session + 345000,
              hero: live.hero.name,
              matchId: live.map.matchid,
              frames: 712,
              events: 29,
              gaps: 1,
              goldFrames: 701,
              inventoryFrames: 698,
              related: [t, t - 5000000],
            },
            events: [
              {
                kind: "inventory",
                ms: t + 344000,
                detail: "Cloak added in slot 0",
                confidence: "observed",
              },
              {
                kind: "signal_gap",
                ms: t + 224000,
                detail: "12 seconds between updates",
                confidence: "inferred",
              },
            ],
            metrics: {
              received: 733,
              written: 712,
              rejected: 1,
              duplicates: 20,
              queue: 0,
              commitUs: 92,
              dbBytes: 23487432,
              retentionDays: days,
            },
          };
        },
      };
    },
    { catalog, images },
  );
  await page.goto("http://127.0.0.1:4307");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const begin = performance.now();
  await page.locator(".status-chip").click();
  await click("Dota feed details");
  await page.getByText("Receiving Dota updates").waitFor();
  await page.getByText("0.092 ms").waitFor();
  await page.getByText("inferred", { exact: true }).waitFor();
  await page.getByText(/Gold 701/).waitFor();
  async function checkArt(scope) {
    const pictures = page.locator(scope + " .art img");
    await pictures.nth(4).waitFor({ state: "visible" });
    assert.equal(await pictures.count(), 5);
    await pictures.evaluateAll((imgs) =>
      Promise.all(imgs.map((img) => img.decode())),
    );
    assert(
      await pictures.evaluateAll((imgs) =>
        imgs.every((img) => img.naturalWidth > 1 && img.clientWidth > 1),
      ),
    );
  }
  await checkArt(".gs-live");
  console.log(
    "GSI mocked view through coverage check (ms)",
    Math.round(performance.now() - begin),
  );
  await page.screenshot({ path: "docs/gsi-simulation.png", fullPage: true });
  await page.locator(".gs-live").getByRole("button", { name: "Cloak" }).click();
  await page.getByRole("dialog", { name: "Cloak" }).waitFor();
  await click("Close details");
  await click("Pause recording");
  await click("Resume recording");
  const select = page.getByLabel("Keep telemetry");
  await select.selectOption("90");
  await click("Cancel");
  assert.equal(await select.inputValue(), "0");
  await select.selectOption("30");
  await click("Apply retention");
  await page.waitForFunction(
    () => document.querySelector(".gsi aside select").value === "30",
  );
  await page.getByRole("button", { name: /Related session/ }).click();
  await click("Snapshots");
  await checkArt("summary.gs-row");
  await page.getByText("unknown relic", { exact: true }).waitFor();
  await page.locator(".gs-row strong").click();
  await page.locator("pre").waitFor();
  assert.match(await page.locator("pre").innerText(), /item_dc_unknown_relic/);
  await click("Older");
  await page
    .locator(".gs-row strong")
    .getByText("2,756")
    .or(page.getByText("2,756", { exact: true }))
    .first()
    .waitFor();
  await click("Newer");
  for (const width of [1360, 1024, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const section of ["Recent events", "Snapshots"]) {
      await click(section);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        width + "px " + section,
      );
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    "Mock dashboard passed, including retention confirmation, pause, paging and five widths",
  );
} finally {
  await browser.close();
  await server.close();
}
