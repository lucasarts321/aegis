import { navigator } from "./nav.mjs";
// Test the native wins store via Tauri fixtures without contacting an external API.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
const [captureDir, dist = "dist"] = process.argv.slice(2);
const port = 4352;
const url = "http://127.0.0.1:" + port + "/";
const catalog = ["midway", "dota"].flatMap((collection) =>
  JSON.parse(
    readFileSync("reference/" + collection + "/catalog.json", "utf8"),
  ).map((e) => ({ ...e, collection })),
);
const gear = [
  "Ballista",
  "Power Treads",
  "Butterfly",
  "Mjollnir",
  "Daedalus",
  "Hydra's Breath",
];
function fixture(id, hero, difficulty, items = gear) {
  const enabled =
    difficulty !== null && (hero === "Hoodwink" || hero === "Axe");
  const souvenir =
    hero === "Hoodwink"
      ? "Seed Repeater"
      : catalog.find((e) => e.hero === hero && e.kind === "souvenir")?.name;
  return {
    title: "OpenDota · " + hero,
    url: "https://www.opendota.com/matches/" + id,
    hero,
    difficulty,
    items,
    souvenirs: enabled ? [souvenir] : [],
    statsOn: enabled ? ["Daedalus"] : [],
    opener: enabled && id === 9000000001 ? souvenir : undefined,
    damage: enabled && id === 9000000001 ? 1734567 : null,
    boss: enabled && id === 9000000001 ? 310000 : null,
    finalBoss: enabled && id === 9000000001 ? 80000 : null,
    seconds: 2475,
    notes:
      id === 9000000001
        ? "Valve metadata confirms Puppet King. Damage comes from the event results."
        : id === 9000000002
          ? "Puppet King from the DC Build Brain replay. OpenDota confirms the win and equipment."
          : "",
    enabled,
  };
}
const builds = [
  ...["Hoodwink", "Axe", "Lina", "Spirit Breaker"].map((hero) =>
    fixture(9000000001, hero, 5),
  ),
  fixture(9000000002, "Hoodwink", 5, ["Mage Slayer", ...gear.slice(1)]),
  fixture(9000000003, "Hoodwink", null, ["Mage Slayer"]),
  fixture(9000000004, "Keeper of the Light", null),
  fixture(9000000005, "Sniper", 4),
];
const server = await preview({
  build: { outDir: dist },
  preview: { host: "127.0.0.1", port, strictPort: true },
});
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 1360, height: 960 },
  });
  const errors = [];
  await ctx.route("**/*", (route) => {
    if (route.request().url().startsWith(url)) return route.continue();
    errors.push("Unexpected network request " + route.request().url());
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.addInitScript(
    ({ catalog, builds }) => {
      window.isTauri = true;
      window.calls = [];
      let data = {
        builds,
        updated: Date.now(),
        busy: false,
        status: "",
        error: "",
        enabled: true,
        automatic: true,
      };
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "community_load") return [];
          if (cmd === "gsi_live") return { enabled: false };
          if (cmd === "open_community_source") {
            window.calls.push([cmd, args.url]);
            return;
          }
          if (!cmd.startsWith("wins_")) return;
          window.calls.push([cmd, args]);
          if (cmd === "wins_configure")
            data = {
              ...data,
              enabled: args.enabled,
              automatic: args.automatic,
            };
          if (cmd === "wins_refresh")
            data = {
              ...data,
              busy: true,
              status: "Checking public matches…",
              error: "",
            };
          if (cmd === "wins_stop")
            data = {
              ...data,
              busy: false,
              status: "Stopped",
              error: "Could not reach OpenDota.",
            };
          return { ...data };
        },
      };
    },
    { catalog, builds },
  );
  const panel = page.locator(".ow");
  const click = (name, scope = panel) =>
    scope.getByRole("button", { name, exact: true }).click();
  const field = (name) => panel.getByLabel(name, { exact: true });
  const shot = async (name) => {
    if (!captureDir) return;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll(".ow .art")).every(
        (n) => n.querySelector("img")?.naturalWidth > 0,
      ),
    );
    await page.screenshot({
      path: join(captureDir, "wins-" + name + ".png"),
      fullPage: true,
    });
  };
  const widths = async () => {
    for (const width of [
      1360, 1200, 1081, 1024, 900, 880, 800, 640, 520, 390, 320, 1360,
    ]) {
      await page.setViewportSize({ width, height: width > 640 ? 960 : 760 });
      const issues = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(".ow,.ow *:not(select)"),
        ]
          .filter((n) => n.clientWidth && n.clientWidth < n.scrollWidth - 1)
          .map((n) => n.className || n.tagName),
      );
      assert.deepEqual(
        issues,
        [],
        "Overflow at " + width + " in " + issues.join(" "),
      );
      if (width === 390) await shot("narrow");
    }
  };
  const { go } = navigator(page);
  await page.goto(url);
  await go("Library", "Community builds");
  await panel.getByText("5 matches", { exact: true }).waitFor();
  assert.match(await panel.innerText(), /8 builds/);
  assert.match(await panel.innerText(), /3 eligible/);
  assert.match(await panel.innerText(), /6 \/ 31 heroes/);
  assert.match(await panel.innerText(), /4 heroes on Puppet King/);
  await shot("compact");
  await click("Browse wins");
  assert.equal(await panel.locator(".ow-roster button").count(), 31);
  const hero = field("Winning hero"),
    filter = field("Winning builds");
  await hero.selectOption("Hoodwink");
  assert.equal(await filter.inputValue(), "king");
  assert.match(await panel.innerText(), /Puppet King · 5/);
  assert.match(await panel.innerText(), /Eligible for Coach/);
  assert.equal(
    await panel.getByRole("button", { name: "Power Treads · 2 / 2" }).count(),
    1,
  );
  assert.match(await panel.innerText(), /Item Base Stats on Daedalus/);
  assert.match(await panel.innerText(), /First souvenir/);
  assert.match(await panel.innerText(), /1,734,567/);
  assert.match(await panel.innerText(), /310,000/);
  assert.match(await panel.innerText(), /80,000/);
  assert.equal(
    await panel.locator(".ow-notes b").textContent(),
    "Valve metadata",
  );
  await shot("hoodwink");
  await widths();
  await click("Next win");
  assert.equal(
    await panel.locator(".ow-notes b").textContent(),
    "DC Build Brain",
  );
  assert.doesNotMatch(await panel.innerText(), /First souvenir|1,734,567/);
  await click("Match 9000000002");
  assert.deepEqual(
    await page.evaluate(() =>
      window.calls.filter(([cmd]) => cmd === "open_community_source"),
    ),
    [["open_community_source", builds[4].url]],
  );
  await click("Previous win");
  await filter.selectOption("unknown");
  assert.match(await panel.innerText(), /Difficulty unknown/);
  assert.match(await panel.innerText(), /Reference only/);
  assert.doesNotMatch(await panel.innerText(), /Eligible for Coach/);
  await filter.selectOption("king");
  await hero.selectOption("Keeper of the Light");
  assert.match(await panel.innerText(), /No matching wins/);
  await click("Show all Keeper of the Light wins");
  assert.equal(await filter.inputValue(), "all");
  await click("Hoodwink · 3 wins");
  assert.equal(await hero.inputValue(), "Hoodwink");
  await filter.selectOption("ready");
  await field("Use wins in Coach").uncheck();
  await panel.getByText("Coach disabled", { exact: true }).waitFor();
  await field("Use wins in Coach").check();
  await field("Auto-refresh wins").uncheck();
  assert.equal(await field("Auto-refresh wins").isChecked(), false);
  assert.equal(await field("Use wins in Coach").isChecked(), true);
  await click("Hide wins");
  await click("Refresh wins");
  await panel.getByRole("progressbar").waitFor();
  await click("Stop refresh");
  await panel.getByRole("alert").waitFor();
  assert.match(await panel.innerText(), /Could not reach OpenDota/);
  assert.match(await panel.innerText(), /8 builds/);
  await click("Via DC Build Brain");
  assert.equal(
    await page.evaluate(
      () =>
        window.calls
          .filter(([cmd]) => cmd === "open_community_source")
          .at(-1)[1],
    ),
    "https://github.com/madonchik123/dc-build-brain",
  );

  // The automatic feed is the only source of eligible results for this fixture.
  await go("Play", "Edit run");
  await click("Hoodwink", page);
  await click("Add Souvenirs", page);
  const modal = page.getByRole("dialog");
  await modal.getByRole("textbox").fill("Seed Repeater");
  await click("Seed Repeater", modal);
  await click("Apply", modal);
  await go("Build planner");
  const evidence = page.locator(".mc-evidence");
  await evidence.locator("summary").click();
  assert.match(await evidence.innerText(), /2 matching builds/);
  assert.match(await evidence.innerText(), /Daedalus · 2\/2/);
  assert.doesNotMatch(await evidence.innerText(), /OpenDota · Axe/);
  await go("Library");
  await field("Use wins in Coach").uncheck();
  await go("Play");
  assert.match(await evidence.innerText(), /No matching builds/);
  assert.deepEqual(errors, []);
  console.log(
    "OpenDota discovery UI passed. Mock data covers 31 hero choices, same-match players, verified vs unknown levels, gear frequencies, controls, source links, stopped refresh, retained results, Coach matching and narrow displays.",
  );
} finally {
  await browser.close();
  await server.close();
}
