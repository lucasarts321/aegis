// Rebuild every shop of a recorded run exactly as Aegis saw it, in time order.
// Each shop is frozen before the first purchase, so nothing later can leak in.
//   node scripts/plans/shops.mjs <telemetry copy> <hero> <scan.jsonl> <wins.json|-> <out.json>
import { DatabaseSync } from "node:sqlite";
import { inflateSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { decodeSignal } from "../../src/live.ts";
import { fresh } from "../../src/run.ts";
import {
  clearAutomaticOffers,
  readable,
  Stability,
  syncBuild,
  unreadNote,
  useOffers,
} from "../../src/autofill.ts";
import { clearPurchaseWatch } from "../../src/purchase-watch.ts";
import { slots } from "../../src/context.ts";
import { SocketWatch, socketPlan } from "../../src/sockets.ts";
import { HudWatch } from "../../src/hud.ts";
import { StageWatch } from "../../src/stage.ts";
import { plan } from "../../src/shop.ts";
import { shopPlan } from "../../src/shop-plan.ts";
import { loadCatalog } from "./catalog.mjs";
import { shopFacts } from "../../src/ai/facts.ts";

const lifeKey = "dark_carnival_life_pickup";
const idOf = (e) => [e.collection, e.kind, e.key].join("/");

function patch(v, d) {
  if (Array.isArray(d)) return d[0];
  if (d === null || typeof d !== "object") return d;
  const out = v ?? {};
  for (const [k, x] of Object.entries(d)) {
    if (["__proto__", "constructor", "prototype"].includes(k)) continue;
    if (Array.isArray(x) && !x.length) delete out[k];
    else out[k] = patch(out[k], x);
  }
  return out;
}

/** Decoded game states of one session. Match and account IDs stay behind. */
export function loadStates(file, hero, catalog, from) {
  const key = catalog.find((e) => e.kind === "hero" && e.name === hero).key;
  const db = new DatabaseSync(file);
  const rows = db
    .prepare(
      "SELECT session FROM run_summary WHERE legacy=0 AND hero=? AND start<=? AND end>=?",
    )
    .all("npc_dota_hero_" + key, from + 90000, from);
  if (rows.length !== 1) throw Error("Need one matching session for " + hero);
  const { session } = rows[0];
  const states = [];
  let live = null;
  for (const { ms, payload, codec } of db
    .prepare(
      "SELECT ms,payload,codec FROM frames_v3 WHERE session=? ORDER BY id",
    )
    .iterate(session)) {
    const x = JSON.parse(
      Buffer.from(codec & 1 ? inflateSync(payload) : payload).toString(),
    );
    live = codec & 2 ? patch(live, x) : x;
    const { match, ...decoded } = decodeSignal(
      { session, enabled: true, last: ms, live, error: null },
      catalog,
      ms,
    );
    states.push({ ms, decoded });
  }
  db.close();
  return states;
}

export function rebuild({
  hero,
  scans,
  states,
  catalog,
  builds,
  book,
  observe,
}) {
  const index = new Map(catalog.map((e) => [idOf(e), e]));
  const list = (ids) => ids.map((id) => index.get(id)).filter(Boolean);
  let draft = fresh(hero);
  let live, previous;
  let cursor = 0;
  let sockets = [],
    hud,
    unsure;
  const gate = new Stability(),
    stages = new StageWatch(),
    watcher = new SocketWatch(),
    hudWatch = new HudWatch();
  const shops = [];
  const history = [];
  let open;
  let doubts = 0,
    partial = false,
    nextShop = -Infinity,
    last = -Infinity;

  // The same inputs the desktop app gives its planner.
  function evaluate() {
    const gear = list(draft.gear),
      souvenirs = list(draft.souvenirs);
    const context = {
      ...draft.context,
      stage: draft.context?.stage ?? draft.stageHint?.stage,
    };
    const rows = sockets.filter(
      (r) =>
        live?.positions?.[r.slot] === r.host && draft.gear.includes(r.host),
    );
    const opener =
      context.opener ??
      (draft.souvenirs.length === 1 ? draft.souvenirs[0] : undefined);
    const scanned = socketPlan(rows, index, context, opener, draft.augments);
    const owned = [...gear, ...souvenirs];
    const gold = Number(draft.gold);
    const input = {
      builds,
      book,
      catalog,
      hero,
      pin: draft.pin,
      socket: scanned.socket,
      inventory: rows,
      incoming: rows.length ? watcher.incoming : undefined,
      loose: hud?.loose?.filter((k) => k === "augment").length,
      goldKnown: !!draft.gold,
      gold,
      lives: draft.lives,
      livesKnown: draft.livesKnown === true,
      context: scanned.context,
      positions: draft.positions,
      augments: scanned.augments,
      owned,
      round: "shop",
      offers: list(draft.items).map((entry) => ({
        entry,
        ...draft.cards?.[idOf(entry)],
        effect: draft.effects?.[idOf(entry)],
        cost: draft.prices[idOf(entry)]
          ? Number(draft.prices[idOf(entry)])
          : null,
      })),
    };
    const result = plan(input);
    if (!draft.gold || result.missing) return;
    const view = {
      gold,
      lives: input.livesKnown ? draft.lives : undefined,
      context: scanned.context,
      owned,
      positions: draft.positions,
      inventory: rows,
      hud,
      opener: index.get(opener ?? draft.souvenirs[0])?.name,
      unsure,
    };
    const aegis = shopPlan({ result, ...view });
    const facts = shopFacts({
      input,
      result,
      hud,
      opener: index.get(opener ?? draft.souvenirs[0]),
      stage: draft.stageHint?.label,
      history,
      unread: unsure,
    });
    // The app's own words, without the artwork.
    const { builds: _b, book: _k, catalog: _c, ...bare } = input;
    return {
      facts,
      // Enough to plan the same shop again with changed code.
      replay: { input: bare, view },
      aegis: { ...aegis, steps: aegis.steps.map(({ entry, ...s }) => s) },
    };
  }
  function close() {
    if (!open) return;
    const { before } = open;
    const names = (ids) => list(ids).map((e) => e.name);
    const gained = [
      ...draft.gear.filter((id) => !before.gear.includes(id)),
      ...draft.souvenirs.filter((id) => !before.souvenirs.includes(id)),
    ];
    history.push({
      stage: open.stage ?? "unknown",
      gold: before.gold,
      gained: names(gained),
      livesAfter: draft.livesKnown ? draft.lives : null,
    });
    open = undefined;
  }
  function sync(ms) {
    while (cursor < states.length && states[cursor].ms <= ms) {
      const { decoded } = states[cursor++];
      live =
        decoded.active && decoded.hero === hero && decoded.midway === true
          ? decoded
          : undefined;
      if (!live) continue;
      draft = syncBuild(draft, live, previous);
      previous = live;
    }
  }
  const boardOf = () => draft.items.filter((id) => !id.endsWith("/" + lifeKey));
  function apply(reading, doubt) {
    const prior = open?.board ?? [];
    unsure = doubt;
    draft = useOffers(draft, reading, !doubt);
    if (live?.lives == null && reading.lives != null)
      draft = { ...draft, lives: reading.lives, livesKnown: true };
    if (reading.owned?.length)
      draft = {
        ...draft,
        souvenirs: [...new Set([...draft.souvenirs, ...reading.owned])],
      };
    if (!draft.context?.opener && draft.souvenirs.length === 1)
      draft = {
        ...draft,
        context: { ...draft.context, opener: draft.souvenirs[0] },
      };
    if (draft.round !== "shop") return;
    const now = boardOf();
    const kept = now.filter((id) => prior.includes(id)).length;
    // The same visit continues while the shop stays in view or reopens soon.
    const visit = !!open && last - open.seen < 60000;
    // Less than half the cards surviving means a reroll.
    if (visit && kept * 2 >= Math.max(now.length, prior.length)) return;
    // A tooltip can hide most cards. That never counts as a reroll.
    if (visit && doubt) return;
    const again = visit && !open.partial;
    close();
    open = {
      board: now,
      at: last,
      seen: last,
      stage: draft.stageHint?.label,
      reroll: again,
      partial: !!doubt,
      before: {
        gold: Number(draft.gold),
        gear: draft.gear,
        souvenirs: draft.souvenirs,
        lives: draft.lives,
      },
    };
  }
  // What the live app would hand its AI layer after each frame.
  const report = (ms) => {
    const shown = draft.round === "shop" && draft.items.length && !unsure;
    observe?.(ms, live && shown ? evaluate()?.facts : undefined);
  };
  for (const frame of scans) {
    if (last > 0) report(last);
    if (frame.ms - last < 10) continue;
    if (frame.ms - last > 150000) stages.reset();
    last = frame.ms;
    sync(frame.ms);
    if (!live) continue;
    sockets = watcher.step(
      frame.sockets,
      live.positions,
      index,
      frame.ms / 1000,
    );
    hud = hudWatch.step(frame.hud ?? {});
    if (frame.npc) {
      gate.reset();
      nextShop = -Infinity;
      draft = clearPurchaseWatch(clearAutomaticOffers(draft, true, true));
      if (open) open.left = true;
      continue;
    }
    // Freeze the shop while it settles. Stop at the first sign of spending.
    const settle = () => {
      if (!open || open.left || open.done) return;
      const same =
        Number(draft.gold) === open.before.gold &&
        draft.lives === open.before.lives &&
        draft.gear.length === open.before.gear.length;
      if (!same || frame.ms - open.at > 5000) {
        open.done = true;
        return;
      }
      if (draft.round !== "shop" || !draft.items.length) return;
      const view = evaluate();
      if (!view) return;
      // Prefer a full read to a partial one, then the latest.
      if (open.shop && !open.shop.partial && unsure) return;
      if (!open.shop) shops.push((open.shop = {}));
      Object.assign(open.shop, {
        ms: frame.ms,
        reroll: open.reroll,
        partial: !!unsure,
        ...view,
      });
    };
    if (frame.ms < nextShop - 60) {
      settle();
      continue;
    }
    draft = { ...draft, stageHint: stages.step(frame.marker) };
    const r = frame.reading;
    if (open && r.round === "shop" && last - open.seen < 60000)
      open.seen = last;
    const action = gate.step(r);
    doubts = action === "review" ? doubts + 1 : 0;
    nextShop =
      frame.ms +
      (action === "confirming" || action === "updating" || doubts === 1
        ? 500
        : 1500);
    const clear = () =>
      (draft = clearAutomaticOffers(
        draft,
        draft.round === "shop",
        draft.round === "souvenir",
      ));
    if (action === "apply") {
      partial = false;
      apply(r);
    } else if (action === "review") {
      if (doubts === 1) {
        if (!partial) clear();
      } else {
        const rest = readable(r);
        partial = !!rest;
        if (rest) apply(rest, unreadNote(r, rest));
        else clear();
      }
    } else if (action === "confirming") {
      if (!partial) clear();
    } else if (action === "left") {
      partial = false;
      clear();
      draft = clearPurchaseWatch(draft);
      if (open) open.left = true;
    }
    settle();
  }
  return shops;
}

export function loadBook() {
  return JSON.parse(
    readFileSync(
      new URL("../../public/intelligence.json", import.meta.url),
      "utf8",
    ),
  );
}

if (process.argv[1]?.endsWith("shops.mjs")) {
  const [db, hero, scanFile, winsFile, out, replayOut] = process.argv.slice(2);
  const catalog = loadCatalog();
  const scans = readFileSync(scanFile, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const library =
    winsFile === "-" ? undefined : JSON.parse(readFileSync(winsFile, "utf8"));
  const shops = rebuild({
    hero,
    scans,
    states: loadStates(db, hero, catalog, scans[0].ms),
    catalog,
    book: loadBook(),
    builds: library && [...library.manual, ...library.wins],
  });
  const origin = scans[0].ms;
  writeFileSync(
    out,
    JSON.stringify(
      shops.map((s, i) => ({
        id: hero + "-" + (i + 1),
        at: Math.round((s.ms - origin) / 1000),
        ...s,
        replay: undefined,
      })),
      null,
      1,
    ),
    { flag: "wx" },
  );
  if (replayOut)
    writeFileSync(
      replayOut,
      JSON.stringify(
        shops.map((s, i) => ({ id: hero + "-" + (i + 1), ...s.replay })),
      ),
      { flag: "wx" },
    );
  for (const s of shops)
    console.log(
      Math.round((s.ms - origin) / 1000) + "s",
      s.facts.next_fight,
      "gold",
      s.facts.gold,
      "offers",
      s.facts.offers.length,
      s.reroll ? "reroll" : "",
      s.partial ? "partial" : "",
      "|",
      s.aegis.headline,
    );
}
