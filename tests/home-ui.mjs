// The home screen before a match, the remembered shop reading and the
// celebration after a first win. Optional argument: folder for pictures.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { navigator } from "./nav.mjs";

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const server = await preview({
  preview: { host: "127.0.0.1", port: 4398, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const clip = readFileSync("tests/pattern.mp4", "base64");
  await page.addInitScript(
    ({ catalog, clip }) => {
      if (sessionStorage.getItem("steady")) Math.random = () => 0;
      window.isTauri = true;
      window.calls = [];
      const run = (hero, outcome, at) => ({
        hero,
        outcome,
        at,
        damage: "451214",
        boss: "39663",
        kills: "554",
        deaths: "",
        taken: "",
        notes: "",
        source: "Test",
      });
      localStorage.runs ??= JSON.stringify([
        run("Venomancer", "Win", 2000),
        run("Axe", "Loss", 1000),
      ]);
      window.__TAURI_INTERNALS__ = {
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { windowLabel: "main", label: "main" },
        },
        invoke: async (cmd, args) => {
          window.calls.push(cmd);
          if (cmd === "plugin:app|version") return "1.15.0";
          if (cmd === "update_status")
            return {
              installed: true,
              version: localStorage.testUpdate ?? null,
            };
          if (cmd === "update_install") throw "The update file is damaged.";
          if (cmd === "record_matches") window.recordOn = args.on;
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "hero_render")
            return (
              await fetch(
                args.moving
                  ? "data:video/mp4;base64," + clip
                  : "/reference/renders/oracle.png",
              )
            ).arrayBuffer();
          if (cmd === "finished_runs" || cmd === "reviewed_runs") return [];
          if (cmd === "gsi_live")
            return {
              enabled: true,
              session: 0,
              live: null,
              last: 0,
              error: window.failure ?? null,
              review: window.recordOn
                ? { state: "Ready", frames: 0, session: 0 }
                : undefined,
            };
          if (cmd === "phone_update") window.cue = args.cue;
        },
      };
    },
    { catalog, clip },
  );
  await page.goto("http://127.0.0.1:4398");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const ready = page.getByText(
    "Everything’s ready. Open Dota and start Midway.",
  );
  const hero = page.locator(".next-hero h1");
  const shot = async (name) => {
    if (!out) return;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    await page.screenshot({ path: out + "/" + name + ".png", fullPage: true });
  };

  // The coach is on with no clicks, also for someone who had it off in 1.10.
  await ready.waitFor();
  await page.evaluate(() => (localStorage.shopReading = "false"));
  await page.reload();
  await ready.waitFor();
  assert.equal(
    await page.getByText("Shop reading", { exact: true }).count(),
    1,
  );
  for (const name of [/shop reading/i, /record/i, /voice/i])
    assert.equal(
      await page.locator(".home").getByRole("button", { name }).count(),
      0,
    );
  const { go, setup } = navigator(page);
  await button("Try sample shop").click();
  await page.locator(".plan-step").first().waitFor();
  assert(await button(/^Mark .* bought$/).count(), "a plan without Dota");
  await button("Back to live").click();
  await ready.waitFor();
  await setup("Pause shop reading");
  await button("Resume shop reading").waitFor();
  // A pause ends when Aegis is opened again.
  await page.reload();
  await ready.waitFor();

  // A new hero each time Aegis opens, the same one on both screens.
  const met = [await hero.textContent()];
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await ready.waitFor();
    met.push(await hero.textContent());
  }
  assert.equal(new Set(met).size, 4, "someone new each time: " + met);
  await page.evaluate(() => sessionStorage.setItem("steady", "1"));
  await page.evaluate(() => localStorage.removeItem("heroesShown"));
  await page.reload();
  await ready.waitFor();
  assert.equal(await hero.textContent(), "Oracle");
  await page.getByText("Public runs win 46% of the time.").waitFor();
  await page.waitForFunction(() => {
    const clip = document.querySelector(".hero-render video");
    return clip?.videoWidth > 0 && clip.currentTime > 0.2;
  });
  assert.equal(
    await page.evaluate(() => window.cue.view.home.hero.render),
    "renders/oracle.png",
  );
  assert.equal(await page.locator(".next-first li").count(), 3);
  let home = await page.evaluate(() => window.cue.view.home);
  assert.deepEqual(
    [home.hero.name, home.done, home.total, home.last.hero.name],
    ["Oracle", 1, 31, "Venomancer"],
  );
  assert.equal(home.souvenirs.length, 3);
  await page.locator(".home-last").getByText("451,214").waitFor();
  await shot("home");
  await button("Another hero").click();
  const second = await hero.textContent();
  assert.notEqual(second, "Oracle");
  await page.waitForFunction(
    (name) => window.cue.view.home.hero.name === name,
    second,
  );
  await button("Show Oracle").click();
  assert.equal(await hero.textContent(), "Oracle");
  await button("See the build").click();
  await page.locator("dialog.hero-card .openers li").first().waitFor();
  await button("Close details").click();

  for (const width of [1920, 1360, 1100, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "home overflows at " + width,
    );
    await shot("home-" + width);
  }
  await page.setViewportSize({ width: 1360, height: 900 });

  // Recording is a remembered switch, and leaves shop reading alone.
  const chip = page.locator(".status-chip");
  const more = page.locator(".st-about summary");
  await setup("Record whole matches");
  await page.reload();
  await chip.click();
  await shot("setup");
  await more.click();
  await page.getByText("Starts with your match. Saved on this PC").waitFor();
  await button("Stop recording").waitFor();
  await page.getByText("Up to date. New versions install").waitFor();
  await shot("setup-more");
  await button("Stop recording").click();
  await button("Record whole matches").waitFor();
  assert.equal(await page.evaluate(() => window.recordOn), false);

  // A version that arrived while Aegis was open.
  await page.evaluate(() => (localStorage.testUpdate = "1.15.0"));
  await page.reload();
  await page.getByText("Aegis 1.15 is ready", { exact: true }).waitFor();
  await shot("update");
  await button("Update now").click();
  await page.getByText("The update file is damaged.").waitFor();
  await button("Update now").waitFor();
  await page.evaluate(() => {
    delete localStorage.testUpdate;
    localStorage.version = "1.9.0";
  });
  await page.reload();
  await page.locator(".toast", { hasText: "Aegis updated to 1.15." }).waitFor();
  assert.equal(await page.getByText("is ready", { exact: false }).count(), 0);
  await ready.waitFor();

  // The window's own buttons.
  await button("Minimize window").click();
  await button("Maximize window").click();
  await button("Close window").click();
  const calls = await page.evaluate(() =>
    window.calls.filter((c) => c.startsWith("plugin:window")),
  );
  assert.deepEqual(calls, [
    "plugin:window|minimize",
    "plugin:window|toggle_maximize",
    "plugin:window|close",
  ]);

  // Trouble replaces the good news, on the phone too.
  await page.evaluate(() => (window.failure = "Port 41906 is busy"));
  await page.getByText("I can’t hear Dota").waitFor();
  assert.equal(await ready.count(), 0);
  await page.waitForFunction(() => !window.cue.view);
  await page.evaluate(() => (window.failure = undefined));
  await ready.waitFor();

  // Marking an old win is quiet. A first win in a real run is not.
  const cheer = page.locator(".cheer");
  await page.evaluate(() => {
    localStorage.heroesWon = '["Lina"]';
  });
  await page.reload();
  await ready.waitFor();
  await page.waitForFunction(() =>
    localStorage.celebratedHeroes.includes("Lina"),
  );
  assert.equal(await cheer.count(), 0);
  await page.evaluate(() => {
    const runs = JSON.parse(localStorage.runs);
    runs.push({ ...runs[0], hero: "Oracle", at: 3000 });
    localStorage.runs = JSON.stringify(runs);
  });
  await page.reload();
  await cheer.getByText("Oracle completed!").waitFor();
  await cheer.getByText("3/31 heroes to Baby Roshan").waitFor();
  await page.waitForTimeout(900);
  if (out) await page.screenshot({ path: out + "/cheer.png" });
  await button("Close celebration").click();
  assert.notEqual(await hero.textContent(), "Oracle", "the next hero moved on");
  await page.reload();
  await ready.waitFor();
  await page.waitForTimeout(400);
  assert.equal(await cheer.count(), 0, "only once");
  await go("Library");
  assert.deepEqual(errors, []);
  console.log(
    "Home passed · remembered reading, next hero on both screens, window buttons, trouble, celebration, six widths",
  );
} finally {
  await browser.close();
  await server.close();
}
