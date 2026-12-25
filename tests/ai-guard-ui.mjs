// The AI layer in the real window: off, on, after a restart and failing.
// Replies are made up. Run `npm run build` first.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const catalog = ["midway", "dota"].flatMap((collection) =>
  read("reference/" + collection + "/catalog.json").map((e) => ({
    ...e,
    collection,
  })),
);
const shop = read(".work/vision-shop.json"),
  souvenir = read(".work/vision-souvenir.json");
const server = await preview({
  preview: { host: "127.0.0.1", port: 4317, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(
    ({ catalog, shop, souvenir }) => {
      const store = (k, v) =>
        v === undefined
          ? JSON.parse(sessionStorage.getItem(k) ?? "null")
          : sessionStorage.setItem(k, JSON.stringify(v));
      window.ai = { asked: [], store };
      window.isTauri = true;
      window.frame = {
        map: { name: "camp", matchid: "815" },
        hero: { name: "npc_dota_hero_shredder" },
        gold: 2756,
        items: {
          slot0: { name: "item_boots" },
          neutral0: { name: "item_dark_carnival_souvenir_activator" },
        },
        emptyItemSlots: ["slot1", "slot2", "slot3", "slot4", "slot5"],
      };
      window.session = 100;
      window.failure = null;
      window.delivery = "waiting";
      window.scans = {
        shop,
        souvenir,
        empty: { ...shop, words: [] },
        combat: {
          width: 3440,
          height: 1440,
          preview: "",
          words: [{ text: "STAGE 3-3", x: 1660, y: 9, w: 120, h: 14 }],
        },
        fuzzy: {
          ...shop,
          words: shop.words.map((w) =>
            w.text === "INSIGHT" ? { ...w, text: "INSIGXT" } : w,
          ),
        },
      };
      window.screenKey = "shop";
      window.calls = 0;
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "reference_catalog") return catalog;
          if (cmd === "reference_image") return "/reference/" + args.path;
          if (cmd === "reviewed_runs") {
            const row = {
              id: "sample-1",
              source: "Reviewed fixture",
              hero: "Axe",
              outcome: "Win",
              damage: "1030",
              boss: "321",
              kills: "6",
              deaths: "0",
              taken: "91",
              notes: "Test run",
            };
            const batch = [row, { ...row }];
            if (window.nextBatch)
              batch.push({ ...row, id: "sample-2", source: "Another fixture" });
            return batch;
          }
          if (cmd === "gsi_live")
            return {
              enabled: true,
              session: window.session,
              live: window.frame,
              last: Date.now() - (window.stale ? 20000 : 0),
              error: window.failure,
            };
          if (cmd === "scan_dota") {
            window.calls++;
            window.lastScanSession = args?.reviewSession;
            return window.scans[window.screenKey];
          }
          if (cmd === "scan_photo") {
            if (!(args instanceof Uint8Array))
              throw Error("expected binary IPC");
            return window.scans[window.screenKey];
          }
          if (cmd === "phone_status") return window.delivery;
          if (cmd === "phone_start")
            return "http://127.0.0.1:4317/#" + "ac".repeat(16);
          if (cmd === "phone_stop") window.shareStopped = true;
          if (cmd === "phone_update") window.lastCue = args.cue;
          if (cmd === "ai_enabled") return !!store("on");
          if (cmd === "ai_saved")
            return (store("plans") ?? []).filter((p) => p.core === args.core);
          if (cmd === "ai_ask") {
            window.ai.asked.push(args.job);
            if (store("fail")) return { reason: "day limit" };
            const facts = JSON.parse(args.job.request.input.split("\n")[1]);
            const cloak = facts.offers.find((o) => o.name === "Cloak");
            const plan = {
              headline: "Stand-in headline",
              steps: [
                {
                  action: "buy",
                  offer_id: cloak.id,
                  quantity: 1,
                  total_price: 1,
                  goes_on: null,
                  keep_in_backpack: false,
                  replaces: null,
                  why: "Stand-in reason.",
                },
              ],
              gold_left: 5,
              saving: null,
              overlooked: [],
              hunt: ["Stand-in hunt"],
              build_note: "",
            };
            store("plans", [
              ...(store("plans") ?? []),
              { ...args.job.saved, core: args.job.core, plan },
            ]);
            return { plan };
          }
        },
      };
    },
    { catalog, shop, souvenir },
  );
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  // Start on a shop and give the layer time to act on it.
  const open = async (state) => {
    await page.evaluate((state) => {
      for (const [k, v] of Object.entries(state)) window.ai.store(k, v);
    }, state);
    await page.reload();
    await page.waitForFunction(() => window.lastCue?.view?.plan);
    const local = await page.evaluate(() => window.lastCue.view.plan.headline);
    await page.waitForTimeout(7000);
    return page.evaluate(
      (local) => ({
        local,
        asked: window.ai.asked,
        plan: window.lastCue.view.plan,
      }),
      local,
    );
  };
  await page.goto("http://127.0.0.1:4317");
  const off = await open({ on: false });
  assert.equal(off.asked.length, 0);
  assert.equal(off.plan.headline, off.local);

  const on = await open({ on: true });
  assert.equal(on.local, off.local, "the local plan comes first");
  assert.equal(on.asked.length, 1);
  assert.equal(on.plan.headline, "Stand-in headline");
  // The wrong price and gold in the reply are replaced by the shop's own.
  const price = on.plan.steps[0].cost;
  assert.ok(price > 1);
  assert.equal(on.plan.remaining, 2756 - price);
  assert.ok(on.plan.steps[0].path);
  const sent = JSON.stringify(on.asked[0].request);
  assert.ok(!/815|session|steam|matchid/i.test(sent), "private data");

  // A reload stands in for a restart. The saved plan needs no new call.
  const again = await open({});
  assert.equal(again.asked.length, 0);
  assert.equal(again.plan.headline, "Stand-in headline");

  const failing = await open({ plans: [], fail: true });
  assert.equal(failing.asked.length, 1);
  assert.equal(failing.plan.headline, off.local);
  assert.deepEqual(errors, []);
  console.log("Off, on, restarted and failing all passed");
} finally {
  await browser.close();
  await server.close();
}
