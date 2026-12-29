// Exercise the exact phone document offline. No LAN listener, Tauri process,
// external assets, or real speech output are needed for this browser test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright-core";

const data = (type, file) =>
  "data:" +
  type +
  ";base64," +
  readFileSync("src-tauri/src/phone/" + file).toString("base64");
// phone.rs fills these in the same way.
const html = readFileSync("src-tauri/src/phone.html", "utf8")
  .replace("{{manrope}}", data("font/woff2", "manrope.woff2"))
  .replace("{{cinzel}}", data("font/woff2", "cinzel.woff2"));
const catalog = JSON.parse(
  readFileSync("reference/midway/catalog.json", "utf8"),
);
function icon(key) {
  const { name, path } = catalog.find((entry) => entry.key === key);
  return { name, path };
}
const hero = icon("dawnbreaker");
const pick = icon("cyclone");
const shop = {
  title: "Buy " + pick.name,
  detail: "Dodge the boss attack. You will have 2,042 gold left.",
  gold: 5142,
  view: {
    hero,
    mode: "Live",
    stage: "Final boss",
    lives: 0,
    hasGold: true,
    kind: "shop",
    reason: "Dodge the boss attack.",
    source: "Shop",
    picks: [{ ...pick, cost: 3100, effect: "Cyclone" }],
    remaining: 2042,
    notes: ["Keep one active slot free."],
    gear: [icon("cloak"), icon("mage_slayer"), icon("force_staff")],
    souvenirs: [icon("dark_carnival_relic_old_pebble")],
  },
};
const token = "a7".repeat(16);
const origin = "http://127.0.0.1:4317/";
const browser = process.argv.includes("--webkit")
  ? await webkit.launch({ headless: true })
  : await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(5500);
  const problems = [];
  const art = new Set();
  const revisions = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.addInitScript(() => {
    // Headless Windows WebKit has no native voice service.
    window.speechSynthesis ??= {};
    window.SpeechSynthesisUtterance ??= class {
      constructor(text) {
        this.text = text;
      }
    };
    window.speechSynthesis.speak = (message) => (window.spoken = message.text);
    window.speechSynthesis.cancel = () => (window.spoken = "");
  });

  // Hold a matching revision until an update or a heartbeat, like phone.rs.
  let cue = null,
    revision = 0,
    wake;
  function publish(next) {
    cue = next;
    revision += 1;
    wake?.();
  }
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // WebKit routes same-origin, in-memory blob images through the test interceptor.
    if (url.protocol === "blob:" && url.origin + "/" === origin)
      return route.continue();
    const headers = request.headers();
    // The pairing secret belongs in the fragment and bearer header only.
    if (
      url.origin + "/" !== origin ||
      url.search.includes(token) ||
      url.pathname.includes(token) ||
      headers.referer?.includes(token)
    ) {
      problems.push("Unexpected network request or token in URL");
      return route.abort();
    }
    if (url.pathname === "/") {
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: {
          "content-security-policy":
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; font-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
          "referrer-policy": "no-referrer",
        },
        body: html,
      });
    }
    if (
      headers.authorization !== "Bearer " + token ||
      request.method() !== "GET"
    ) {
      problems.push("Missing bearer token or wrong method on " + url.pathname);
      return route.fulfill({ status: 401 });
    }
    if (url.pathname === "/art") {
      const path = url.searchParams.get("path");
      if (
        path !== "renders/oracle.png" &&
        path !== "midway/baby-roshan.png" &&
        !catalog.some((entry) => entry.path === path)
      ) {
        problems.push("Unrecognized catalog image " + path);
        return route.fulfill({ status: 404 });
      }
      art.add(path);
      return route.fulfill({ path: "reference/" + path });
    }
    if (url.pathname !== "/cue") {
      problems.push("Unexpected endpoint " + url.pathname);
      return route.abort();
    }
    const previous = headers["x-aegis-revision"];
    revisions.push(previous);
    if (previous === String(revision)) {
      await new Promise((resolve) => {
        const timeout = setTimeout(resolve, 2000);
        wake = () => {
          clearTimeout(timeout);
          resolve();
        };
      });
    }
    if (cue === "revoked") return route.fulfill({ status: 401 });
    if (cue === "offline") return route.abort();
    return route.fulfill({
      headers: { "x-aegis-revision": String(revision) },
      contentType: "application/json",
      body: JSON.stringify(cue),
    });
  });

  const visible = (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  const read = page.getByRole("button", { name: "Read advice aloud" });
  await page.goto(origin + "#" + token);
  await visible("Connected");
  await page.getByRole("main").waitFor();
  assert.equal(await read.isVisible(), false, "No speech before first cue");
  publish(shop);
  await visible(hero.name);
  await visible(shop.title);
  await visible("0");
  await visible("5,142");
  await visible("3,100");
  await visible("2,042");
  await visible("Next fight: Final boss");
  await page.waitForFunction(
    () =>
      [...document.images].filter(
        (image) => image.src.startsWith("blob:") && image.naturalWidth > 1,
      ).length >= 6,
  );
  assert(art.has(hero.path) && art.has(pick.path), "Hero and purchase artwork");
  await page.getByText("Full advice", { exact: true }).tap();
  await visible(shop.detail);
  await page.getByText("Your build", { exact: true }).tap();
  await page.getByText(/Cloak · Mage Slayer · Force Staff/).waitFor();
  await page.getByText("Full advice", { exact: true }).tap();
  await page.getByText("Your build", { exact: true }).tap();
  await read.tap();
  assert((await page.evaluate(() => window.spoken)).includes(shop.title));
  for (const [width, height] of [
    [320, 568],
    [375, 812],
    [390, 844],
    [430, 932],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      "Horizontal overflow or missing mobile viewport at " + width,
    );
    const box = await page
      .getByText(shop.title, { exact: true })
      .first()
      .boundingBox();
    assert(
      box && box.y >= 0 && box.y + box.height <= height,
      "Action visible at " + width,
    );
  }

  // After a confirmed purchase, neither the call nor active speech may linger.
  publish({
    title: "Watching for offers",
    detail: "Keep Dota in front.",
    gold: 2042,
    view: {
      ...shop.view,
      kind: "wait",
      reason: "Keep Dota in front.",
      picks: [],
      notes: [],
      remaining: undefined,
      gear: [...shop.view.gear, pick],
    },
  });
  await visible("Watching for offers");
  assert.equal(await page.getByText(shop.title).isVisible(), false);
  assert.equal(
    await page.getByText("3,100", { exact: true }).isVisible(),
    false,
  );
  assert.equal(await page.evaluate(() => window.spoken), "");
  assert(revisions.includes("1"), "Long polling reuses the latest revision");

  // A follow-up purchase must contribute to the total without hiding the first.
  publish({
    ...shop,
    view: {
      ...shop.view,
      picks: [...shop.view.picks, { ...icon("moon_shard"), cost: 2042 }],
      remaining: 0,
    },
  });
  await visible(shop.title);
  await visible("2. Moon Shard");
  const order = page.getByRole("article");
  await order.getByText("5,142", { exact: true }).waitFor();
  await order.getByText("0", { exact: true }).waitFor();

  // The full plan replaces the single pick and stays readable on every phone.
  const whole = {
    ...shop,
    view: {
      ...shop.view,
      notes: ["Never shown twice."],
      summary: {
        title: "Two buys, then reroll for 190",
        left: "Left to spend after the reroll",
        bank: "Skip the 209 reroll.",
      },
      bought: [{ name: "Cloak", path: icon("cloak").path, cost: 550 }],
      dontMiss: [
        {
          title: "Check the Augment Amplifier card",
          text: "I could only read the downside: −9 Strength.",
        },
      ],
      direction: {
        name: "Seed Repeater",
        text: "Chase Acorn Shot, Seed Repeater and Mistwoods Wayfarer augments.",
      },
      plan: {
        headline: "Buy Item Base Stats + 3 extra lives",
        steps: [
          {
            kind: "buy",
            name: "Item Base Stats",
            path: pick.path,
            cost: 990,
            effect: "All item base stats +50%",
            socket: "Daedalus, socket 2",
            note: "Your sixth item is finished, so every stat grows.",
          },
          {
            kind: "life",
            name: "3 extra lives",
            cost: 2040,
            note: "680 each. Recheck the price after each one.",
          },
          {
            kind: "reroll",
            name: "Reroll the shop",
            cost: 190,
            note: "Buy first, the offers change.",
          },
        ],
        spend: 3030,
        remaining: 1922,
        bank: "Skip the 209 reroll.",
        missed: [
          "Unused augment beside your inventory. Hover it to check the effect, then try Butterfly, which has an open socket.",
        ],
        hunt: ["Assault Cuirass (needs Chainmail)", "Item Base Stats"],
        build: ["338 attack speed", "50% magic resistance", "2 open sockets"],
      },
    },
  };
  publish(whole);
  await visible("Two buys, then reroll for 190");
  await visible("Build around Seed Repeater");
  await visible(
    "Chase Acorn Shot, Seed Repeater and Mistwoods Wayfarer augments.",
  );
  await visible("Item Base Stats");
  await visible("Put it in Daedalus, socket 2");
  await visible("3 extra lives");
  await visible("Reroll the shop");
  assert.deepEqual(
    await page
      .locator("#steps li")
      .evaluateAll((rows) => rows.map((r) => r.className + r.innerText[0])),
    ["done" + "C", "now2", "3", "4"],
    "A bought step is ticked and the next one is lit",
  );
  await visible("Check the Augment Amplifier card");
  assert.equal(await page.getByText("Never shown twice.").count(), 0);
  assert(
    await page.evaluate(() => document.fonts.check("700 16px Manrope")),
    "The phone uses the font of the PC",
  );
  await visible("338 attack speed · 50% magic resistance · 2 open sockets");
  assert.equal(await page.locator("#left b").textContent(), "1,922");
  assert.equal(
    await page.locator("#left span").textContent(),
    "Left to spend after the reroll",
  );
  for (const id of ["primary", "effect", "reason", "now", "later"])
    assert.equal(await page.locator("#" + id).isVisible(), false, id);
  await read.tap();
  const said = await page.evaluate(() => window.spoken);
  assert.match(said, /1\. Item Base Stats, 990 gold, socket into Daedalus/);
  assert.match(said, /Unused augment/);
  assert.doesNotMatch(said, /undefined/);
  assert.doesNotMatch(
    await page.locator("main").innerText(),
    /\p{Extended_Pictographic}/u,
  );
  for (const [width, height] of [
    [320, 568],
    [375, 812],
    [390, 844],
    [430, 932],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      "Plan overflow at " + width,
    );
    const step = await page
      .locator("#steps")
      .getByText("Item Base Stats", { exact: true })
      .boundingBox();
    assert(
      step && step.y >= 0 && step.y + step.height <= height,
      "First step visible at " + width,
    );
    if (process.env.PHONE_SHOTS)
      await page.screenshot({
        path: process.env.PHONE_SHOTS + "/plan-" + width + ".png",
        fullPage: true,
      });
  }
  // What must not be missed: an unread card, a free reroll, a loose augment.
  const loose = {
    name: "Place your augment",
    text: "Butterfly has an open socket.",
  };
  publish({
    ...whole,
    view: {
      ...whole.view,
      reminders: [loose],
      plan: {
        ...whole.view.plan,
        unread: ["The third card is covered. Check it before you buy."],
        steps: whole.view.plan.steps.map((s) =>
          s.kind === "reroll"
            ? { ...s, name: "Reroll for free", cost: undefined }
            : s,
        ),
        reroll: { free: true, cost: 0, use: true, text: "Use it now." },
        missed: ["Unused augment beside your inventory. " + loose.text],
        bank: "",
      },
    },
  });
  await visible("I couldn’t read one card");
  await visible("Two buys, then reroll for 190");
  await visible("Place your augment");
  assert.equal(await page.getByText(loose.text).count(), 1, "One reminder");
  assert.equal(await page.locator("#steps li.free").count(), 1);
  assert.equal(await page.locator("#reroll").isVisible(), false);
  if (process.env.PHONE_SHOTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: process.env.PHONE_SHOTS + "/alerts.png",
      fullPage: true,
    });
  }
  publish({
    ...whole,
    view: {
      ...whole.view,
      summary: {
        title: "Two buys, then save",
        left: "Left after these buys",
        bank: "Save the last 1,922 for Butterfly. Hold it for a richer shop.",
      },
      plan: {
        ...whole.view.plan,
        steps: whole.view.plan.steps.slice(0, 2),
        bank: "",
        reroll: {
          free: true,
          cost: 0,
          use: false,
          text: "Hold it for a richer shop.",
        },
      },
    },
  });
  await visible("Don’t reroll yet");
  assert.equal(
    await page.locator("#bank").textContent(),
    "Save the last 1,922 for Butterfly.",
  );
  // The reminder and the savings goal both outlive the shop.
  publish({
    title: "Save for " + pick.name,
    detail: "Keep Dota in front.",
    gold: 1240,
    view: {
      ...shop.view,
      kind: "wait",
      source: "Until the next shop",
      reason: "Keep Dota in front.",
      picks: [],
      notes: [],
      remaining: undefined,
      goal: { ...pick, cost: 3100 },
      reminders: [loose],
    },
  });
  await visible("1,860 to go at the last price shown");
  await visible("Place your augment");
  assert.equal(
    await page.locator("#goal progress").getAttribute("value"),
    "1240",
  );
  if (process.env.PHONE_SHOTS) {
    await page.waitForTimeout(300);
    await page.screenshot({ path: process.env.PHONE_SHOTS + "/goal.png" });
  }
  publish(shop);
  await visible(shop.title);
  assert.equal(await page.locator("#goal").isVisible(), false);
  assert.equal(await page.locator("#remind .callout").count(), 0);
  assert.equal(await page.locator("#steps").isVisible(), false);
  assert.equal(await page.locator("#extra").isVisible(), false);
  assert.equal(await page.locator("#bank").isVisible(), false);

  publish({
    ...shop,
    title: "Save for " + pick.name,
    gold: 734,
    view: {
      ...shop.view,
      kind: "save",
      remaining: undefined,
      gear: [null, null, ...shop.view.gear],
    },
  });
  await visible("Save for " + pick.name);
  await visible("price");
  await visible("gold short");
  await visible("2,366");
  assert.equal(await page.locator("#gear .slot").count(), 6);
  assert.equal(
    await page.locator("#gear .slot:nth-child(3) img").getAttribute("alt"),
    "Cloak",
  );
  // Card text comes from screen recognition. Treat even valid markup as text.
  const literal = 'Check <em data-injection="true">reward</em>';
  publish({
    title: literal,
    detail: "Read the card.",
    gold: 2042,
    view: {
      ...shop.view,
      kind: "event",
      source: "Crumpy",
      options: [
        {
          ...icon("dark_carnival_relic_old_pebble"),
          effect: "Intelligence -6",
        },
      ],
      picks: [],
      remaining: undefined,
    },
  });
  await visible(literal);
  await visible("Intelligence -6");
  assert.equal(await page.locator("[data-injection]").count(), 0);
  assert.equal(await page.getByText("2. Moon Shard").isVisible(), false);
  publish({
    title: "Game feed unavailable",
    detail: "Close the other copy of AEGIS on your PC.",
    gold: 0,
  });
  await visible("Game feed unavailable");
  await visible("PC connected");
  assert.equal(await page.getByText(literal).isVisible(), false);
  assert.equal(await read.isVisible(), false);
  publish(shop);
  await visible(shop.title);
  await visible("Next fight: Final boss");
  publish({
    ...shop,
    title: "Waiting for live data",
    view: {
      ...shop.view,
      mode: "Paused",
      kind: "paused",
      stage: "",
      hasGold: false,
      picks: [],
      gear: [],
    },
  });
  await visible("Live updates paused");
  assert.equal(
    await page.getByText(shop.title, { exact: true }).isVisible(),
    false,
  );
  assert.equal(await page.getByText("5,142").isVisible(), false);
  publish({
    ...shop,
    view: { ...shop.view, mode: "Manual", warning: "Check the GSI tab." },
  });
  await visible("Game feed unavailable. Check the GSI tab.");
  await visible("Manual coach");
  publish(shop);
  await visible("Next fight: Final boss");
  assert.equal(await page.locator("#warning").isVisible(), false);
  // Before a match the phone has its own home screen.
  const home = {
    hero: { ...icon("oracle"), render: "renders/oracle.png" },
    why: "Public runs win 46% of the time.",
    souvenirs: [
      { ...icon("dark_carnival_relic_old_pebble"), rate: 0.57 },
      { ...icon("dark_carnival_relic_nesting_urn"), rate: 0.44 },
      { ...icon("dark_carnival_relic_serpent_locket"), rate: 0.42 },
    ],
    done: 8,
    total: 31,
    last: { hero: icon("venomancer"), outcome: "Win" },
    note: "Start Midway. Your plan appears here.",
  };
  publish({
    title: "Oracle is next for Baby Roshan",
    detail: home.note,
    gold: 0,
    view: { home },
  });
  await visible("Next hero for Baby Roshan");
  await visible("8/31");
  await visible("57%");
  await visible(home.note);
  assert(art.has("renders/oracle.png"), "the large picture");
  assert.equal(await page.locator("#live").isVisible(), false);
  assert.equal(await read.isVisible(), false);
  await page.waitForFunction(() =>
    [...document.querySelectorAll("#home img")].every(
      (image) => image.naturalWidth > 1,
    ),
  );
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      "Home overflows at " + width,
    );
  }
  if (process.env.PHONE_SHOTS)
    await page.screenshot({
      path: process.env.PHONE_SHOTS + "/home.png",
      fullPage: true,
    });
  // While heroes are being picked the same screen names one, and two others.
  publish({
    title: "Pick Oracle",
    detail: home.why,
    gold: 0,
    speechKey: "draft:Oracle",
    view: {
      home: {
        ...home,
        souvenirs: [],
        note: "Picked by your team: Lina, Mars.",
        draft: {
          label: "Pick this hero",
          others: [
            { ...icon("shredder"), note: "About 41%, still needed" },
            { ...icon("legion_commander"), note: "About 48%, already won" },
          ],
        },
      },
    },
  });
  await visible("Pick this hero");
  await visible("Also good right now");
  await visible("About 48%, already won");
  await visible("Picked by your team: Lina, Mars.");
  assert.equal(await page.getByText("Next hero for Baby Roshan").count(), 0);
  if (process.env.PHONE_SHOTS)
    await page.screenshot({
      path: process.env.PHONE_SHOTS + "/draft.png",
      fullPage: true,
    });
  publish(shop);
  await visible(shop.title);
  assert.equal(await page.locator("#home").isVisible(), false);
  // The first souvenir shows every choice with its rank and public results.
  publish({
    title: "Take Old Pebble",
    detail: "Won 40% of 219 public games.",
    gold: 0,
    view: {
      ...shop.view,
      kind: "souvenir",
      source: "Souvenir pick",
      remaining: undefined,
      notes: [],
      souvenirs: [],
      picks: [
        {
          ...icon("dark_carnival_relic_old_pebble"),
          rank: 1,
          facts: ["40% won in 219 games", "Look for Luminosity augments: heal"],
        },
      ],
      options: [
        {
          ...icon("dark_carnival_relic_supernova"),
          rank: 2,
          facts: ["28% won in 46 games, too few to be sure"],
        },
      ],
    },
  });
  await visible("Look for Luminosity augments: heal");
  assert.match(await page.locator("#extra").innerText(), /Rank 1 · Old Pebble/);
  assert.match(
    await page.locator("#options").innerText(),
    /2\. Phoenix Ash\s+28% won in 46 games/,
  );
  if (process.env.PHONE_SHOTS)
    await page.screenshot({
      path: process.env.PHONE_SHOTS + "/opening.png",
      fullPage: true,
    });
  publish(shop);
  await visible(shop.title);
  publish("offline");
  await visible("Connection lost");
  assert.equal(await page.getByText(literal).isVisible(), false);
  assert.equal(await read.isVisible(), false);
  publish(shop);
  await visible(shop.title);
  publish("revoked");
  await visible("Scan a new code");
  assert.equal(await page.getByText(shop.title).isVisible(), false);
  assert.equal(await read.isVisible(), false);
  const requests = revisions.length;
  await page.goto(origin + "?expired#bad-token");
  await visible("Scan a new code");
  assert.equal(revisions.length, requests, "Reject bad tokens before polling");
  assert.deepEqual(problems, []);
  console.log(
    "Phone page passed · authenticated art, live updates, read aloud, five mobile layouts, offline recovery and revocation",
  );
} finally {
  await browser.close();
}
