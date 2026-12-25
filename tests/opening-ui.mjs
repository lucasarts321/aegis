// The first souvenir screen: every choice ranked, with its public results and
// what to look for next. node tests/opening-ui.mjs [folder for screenshots]
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { join } from "node:path";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4372, strictPort: true },
  ...(process.env.AEGIS_DIST
    ? { build: { outDir: process.env.AEGIS_DIST } }
    : {}),
});
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 960 },
  });
  page.setDefaultTimeout(5400);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const click = (name, p = page) =>
    p.getByRole("button", { name, exact: true }).click();
  await page.goto("http://127.0.0.1:4372");
  await click("Gyrocopter");
  await click("Souvenirs");
  await click("Select souvenirs");
  const box = page.getByRole("dialog");
  for (const name of ["Old Pebble", "Napalm Array", "Wingman's Badge"]) {
    await box.getByRole("textbox").fill(name);
    await click(name, box);
  }
  await click("Apply", box);
  await page.getByText("Take Wingman's Badge", { exact: true }).waitFor();
  const list = page.getByLabel("Souvenirs ranked");
  const rows = await list.locator(".mc-row").allInnerTexts();
  assert.deepEqual(
    rows.map((t) => /Wingman's Badge|Napalm Array|Old Pebble/.exec(t)?.[0]),
    ["Wingman's Badge", "Napalm Array", "Old Pebble"],
  );
  rows.forEach((text, i) => {
    assert.match(text, new RegExp("^" + (i + 1)));
    assert.match(text, /\d+% won in [\d,]+ games/);
    assert.match(text, /Look for .+ augments: /);
    assert.match(text, /Build toward /);
    // Public games hold no damage numbers, so none may be implied.
    assert.doesNotMatch(text, /average damage|avg/i);
  });
  assert.match(rows[1], /Flak Cannon/);
  for (const width of [1360, 801, 390]) {
    await page.setViewportSize({ width, height: 960 });
    assert.equal(
      await list.evaluate((n) => n.scrollWidth > n.clientWidth + 1),
      false,
      "Overflow at " + width,
    );
    if (process.argv[2])
      await page.screenshot({
        path: join(process.argv[2], "opening-" + width + ".png"),
      });
  }
  await click("Mark Napalm Array picked");
  assert.equal(await list.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Opening UI passed · ranks · win rates · augments · three widths",
  );
} finally {
  await browser.close();
  await server.close();
}
