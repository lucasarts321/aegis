import { navigator } from "./nav.mjs";
// The check marks for heroes already won with, and the hero card.
// Optional argument: folder for pictures.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const server = await preview({
  preview: { host: "127.0.0.1", port: 4371, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const run = (hero, outcome, damage) => ({
    hero,
    outcome,
    damage,
    boss: "",
    kills: "",
    deaths: "",
    taken: "",
    notes: "",
    source: "Test",
  });
  await page.addInitScript(
    (runs) => {
      localStorage.runs ??= JSON.stringify(runs);
      localStorage.favoriteArt ??= '["midway/hero/axe"]';
    },
    [run("Venomancer", "Win", "1200345"), run("Axe", "Loss", "800000")],
  );
  await page.goto("http://127.0.0.1:4371");
  const { go } = navigator(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const ticked = (scope) =>
    page.locator(scope + " .art.won").evaluateAll((list) => list.length);
  const settle = async () => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".art")]
        .filter((el) => {
          const b = el.getBoundingClientRect();
          return el.offsetWidth && b.top < innerHeight && b.bottom > 0;
        })
        .every((el) => el.querySelector("img")?.naturalWidth > 0),
    );
  };
  const shot = async (name) => {
    await settle();
    if (out) await page.screenshot({ path: out + "/" + name + ".png" });
  };
  await page.locator(".mc-roster-grid img").first().waitFor();
  assert.equal(await ticked(".mc-roster-grid"), 1, "only the logged win");

  await go("Review");
  await page.getByText("Heroes · 1/31 completed").waitFor();
  const courier = page.getByLabel("Baby Roshan courier").first();
  await courier.getByText("30 heroes to go to earn Baby Roshan").waitFor();
  await shot("journal");
  await courier.getByRole("button", { name: "Mark heroes" }).click();
  assert(await button("Venomancer").isDisabled(), "a logged win stays");
  for (const h of ["Hoodwink", "Lina", "Axe", "Dawnbreaker"])
    await button(h).click();
  await button("Dawnbreaker").click();
  await page.getByText("Heroes · 4/31 completed").waitFor();
  assert.equal(
    await courier.getByRole("progressbar").getAttribute("value"),
    "4",
  );
  await shot("marking");
  await button("Done").click();
  assert.deepEqual(
    await page.evaluate(() => [
      JSON.parse(localStorage.heroesWon),
      JSON.parse(localStorage.runs).length,
      localStorage.favoriteArt,
    ]),
    [["Hoodwink", "Lina", "Axe"], 2, '["midway/hero/axe"]'],
    "marks never become runs, and old favorites are kept",
  );

  await page.reload();
  await page.locator(".mc-roster-grid img").first().waitFor();
  assert.equal(await ticked(".mc-roster-grid"), 4);
  await shot("roster");
  await go("Library");
  await page.locator(".gallery img").first().waitFor();
  assert.equal(await ticked(".gallery"), 4);
  await shot("library");
  await button("Venomancer").click();
  const card = page.locator("dialog.hero-card");
  await card.getByText("1 logged run, 1 win").waitFor();
  await card.getByText("1,200,345").waitFor();
  await card.locator(".openers li").nth(2).waitFor();
  assert.equal(await card.locator("code").count(), 0);
  assert(!/favorite/i.test(await card.innerText()));
  await shot("card");
  if (out) {
    await card.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await shot("card-end");
  }
  await button("Close details").click();
  await button("Kez")
    .click()
    .catch(() => button("Tiny").click());
  await card.getByText("Not completed yet").waitFor();
  await button("I’ve won with this hero").click();
  await card.getByText("You marked this one yourself").waitFor();
  await button("Undo").click();
  await card.getByText("Not completed yet").waitFor();
  await shot("card-new");
  for (const w of [1024, 800, 390, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    assert(
      await card.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth && innerWidth >= el.offsetWidth,
      ),
      "card width " + w,
    );
    if (w === 390) await shot("card-390");
  }
  await button("Close details").click();
  await go("Review");
  for (const w of [1024, 800, 390, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "journal width " + w,
    );
  }
  // The last hero earns the courier.
  await page.setViewportSize({ width: 1360, height: 900 });
  const all = await page.evaluate(async () =>
    (await (await fetch("/reference/midway/catalog.json")).json())
      .filter((e) => e.kind === "hero")
      .map((e) => e.name),
  );
  await page.evaluate(
    (names) => (localStorage.heroesWon = JSON.stringify(names)),
    all.slice(0, -1),
  );
  await page.reload();
  await go("Review");
  await courier.getByText("One more hero to earn Baby Roshan").waitFor();
  await button("Mark heroes").first().click();
  await button(all.at(-1)).click();
  await courier.getByText("Baby Roshan is yours!").waitFor();
  await page.evaluate(() => scrollTo(0, 0));
  await shot("courier-done");
  assert.deepEqual(errors, []);
  console.log("Hero wins, marks and the hero card passed");
} finally {
  await browser.close();
  await server.close();
}
