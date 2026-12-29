import { isInventoryOnly } from "./strategy.ts";
import type { Entry } from "./reference";

type Count = number | string | null;
type Lives = { lives?: Count; extra_lives?: Count };
export type Frame = {
  map?: {
    name?: string;
    customgamename?: string;
    game_state?: string;
    paused?: boolean;
    matchid?: Count;
    clock_time?: Count;
    win_team?: string;
  };
  hero?: Lives & {
    name?: string;
    id?: Count;
    level?: Count;
    max_health?: Count;
  };
  gold?: Count;
  player?: Lives & {
    deaths?: Count;
    gold?: Count;
    gold_reliable?: Count;
    gold_unreliable?: Count;
  };
  items?: Record<string, { name?: string }>;
  emptyItemSlots?: string[];
  abilities?: Record<string, { name?: string }>;
};

export type Signal = {
  review?: { state: string; frames: number; session: number };
  enabled: boolean;
  last: number;
  session: number;
  live: Frame | null;
  error: string | null;
};

export type DecodedSignal = {
  active: boolean;
  status: string;
  midway?: boolean;
  /** Heroes are being picked. `picked` is the player's own, once locked in. */
  draft?: { picked?: string };
  match?: string;
  hero?: string;
  level?: number;
  health?: number;
  gold?: number;
  lives?: number;
  gear?: string[];
  partialGear?: string[];
  positions?: Record<string, string>;
  temporary?: string[];
  souvenirs?: string[];
  unknown: string[];
};

// Fallback for name-less packets. Valve's herolist feed for the Midway roster.
// https://www.dota2.com/datafeed/herolist?language=english
const heroKeys: Record<number, string> = {
  2: "axe",
  5: "crystal_maiden",
  9: "mirana",
  21: "windrunner",
  23: "kunkka",
  25: "lina",
  35: "sniper",
  40: "venomancer",
  50: "dazzle",
  55: "dark_seer",
  70: "ursa",
  71: "spirit_breaker",
  72: "gyrocopter",
  74: "invoker",
  90: "keeper_of_the_light",
  95: "troll_warlord",
  98: "shredder",
  104: "legion_commander",
  105: "techies",
  111: "oracle",
  113: "arc_warden",
  123: "hoodwink",
  126: "void_spirit",
  128: "snapfire",
  129: "mars",
  135: "dawnbreaker",
  136: "marci",
  138: "muerta",
  145: "kez",
  150: "bex",
  155: "largo",
};

const slug = (value: unknown) =>
  typeof value === "string"
    ? value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
    : "";
const id = (a: Entry) => [a.collection, a.kind, a.key].join("/");
const cache = new WeakMap<Entry[], Map<string, Entry>>();

function index(entries: Entry[]) {
  const cached = cache.get(entries);
  if (cached) return cached;
  const result = new Map<string, Entry>();
  // Prefer mode-specific entries. Exact IDs take precedence over display names.
  for (const collection of ["dota", "midway"]) {
    const rows = entries.filter(
      (e) =>
        e.collection === collection &&
        (e.kind === "item" ||
          (collection === "midway" && ["hero", "souvenir"].includes(e.kind))),
    );
    for (const field of ["name", "key"] as const) {
      for (const e of rows) result.set(e.kind + "/" + slug(e[field]), e);
    }
  }
  cache.set(entries, result);
  return result;
}

function count(value: Count | undefined, max: number) {
  const n =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max)
    return n;
}

function matchId(value: Count | undefined) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return;
  const token = String(value).replace(/^0+/, "");
  if (/^[1-9]\d*$/.test(token)) return token;
}

function mode({ map, items, abilities }: Frame) {
  const custom = slug(map?.customgamename);
  const name = slug(map?.name);
  // Live Dark Carnival sessions use the add-on's camp.vpk map and can omit customgamename.
  if (
    !custom &&
    ["camp", "funhouse", "funhouse2", "funhouse3", "firetraps"].includes(name)
  )
    return true;
  if (
    [custom, name].some((n) =>
      /^(?:darkcarnival|midwayofmadness|midwaymadness)(?:gamemode|\d+)?$/.test(
        n,
      ),
    )
  )
    return true;
  if (items?.neutral0?.name === "item_dark_carnival_souvenir_activator")
    return true;
  if (
    Object.values(abilities ?? {}).some(
      (a) =>
        typeof a?.name === "string" &&
        a.name.startsWith("seasonal_dark_carnival_"),
    )
  )
    return true;
  // Some custom games also use a base Dota map. Never guess from its name alone
  // if a separate unidentified custom game has been reported.
  if (
    [
      "dota",
      "dota2",
      "dotaturbo",
      "dotademohero",
      "dotaautochess",
      "overthrow",
      "dota1v1",
    ].includes(custom || name)
  )
    return false;
  return undefined;
}

function equipment(
  frame: Frame,
  catalog: Map<string, Entry>,
  out: DecodedSignal,
) {
  const slots = new Map<number, string>();
  let complete = true;
  function observe(key: string, name?: string) {
    const slot = /^(?:slot([0-8])|backpack([0-2]))$/.exec(key);
    if (!slot) return; // Stash, teleport, neutral and courier are not equipped gear.
    const pos = slot[1] ? Number(slot[1]) : Number(slot[2]) + 6;
    if (typeof name !== "string" || !name.trim()) {
      complete = false;
      return;
    }
    if (slots.has(pos) && slots.get(pos) !== name) {
      slots.set(pos, ""); // Conflicting aliases do not establish ownership.
      return;
    }
    slots.set(pos, name);
  }
  for (const [key, item] of Object.entries(frame.items ?? {}))
    observe(key, item?.name);
  for (const key of frame.emptyItemSlots ?? []) observe(key, "empty");

  const gear: string[] = [],
    souvenirs: string[] = [];
  const item = (key: string) => catalog.get("item/" + slug(key));
  const souvenir = (key: string) =>
    catalog.get(
      "souvenir/" +
        slug(key.replace(/^(?:dc_)?relic_/, "dark_carnival_relic_")),
    );
  const capacity = [...slots.keys()].some((n) => n >= 6) ? 9 : 6;
  for (let i = 0; i < capacity; i++) {
    const raw = slots.get(i);
    if (!raw) {
      complete = false;
      continue;
    }
    if (raw === "empty") {
      (out.positions ??= {})[i] = "";
      continue;
    }
    const key = raw
      .trim()
      .toLowerCase()
      .replace(/^item_/, "");
    const entry =
      item(key) ??
      item(key.startsWith("dc_") ? key.slice(3) : "dc_" + key) ??
      souvenir(key);
    if (!entry || entry.key === "dark_carnival_life_pickup") {
      // A pickup is not an owned item or a remaining-life count.
      out.unknown.push(raw);
      complete = false;
    } else if (entry.kind === "souvenir") souvenirs.push(id(entry));
    else {
      gear.push(id(entry));
      (out.positions ??= {})[i] = id(entry);
      if (isInventoryOnly(entry)) (out.temporary ??= []).push(id(entry));
    }
  }
  if (complete) out.gear = gear;
  else if (gear.length) out.partialGear = gear;
  // A named relic is positive evidence. Never infer loss of a souvenir or
  // acquisition of an augment from a missing entry or a standard hero skill.
  for (const value of Object.values(frame.abilities ?? {})) {
    if (typeof value?.name !== "string") continue;
    const key = value.name.toLowerCase().replace(/^item_/, "");
    if (!/^(?:dark_carnival_|dc_)?relic_/.test(key)) continue;
    const entry = souvenir(key);
    if (entry) souvenirs.push(id(entry));
    else out.unknown.push(value.name);
  }
  if (souvenirs.length) out.souvenirs = [...new Set(souvenirs)];
}

export function decodeSignal(
  signal: Signal,
  entries: Entry[],
  now = Date.now(),
): DecodedSignal {
  const inactive = (status: string): DecodedSignal => ({
    status,
    active: false,
    unknown: [],
  });
  if (signal.error) return inactive("GSI unavailable");
  if (!signal.enabled) return inactive("Recording paused");
  const frame = signal.live;
  if (!frame || !signal.last) return inactive("Waiting for Dota");
  const age = now - signal.last;
  if (!Number.isFinite(age) || age < 0 || age >= 10000)
    return inactive("Signal stale");
  if (frame.map?.paused === true) return inactive("Game paused");
  const state = slug(frame.map?.game_state);
  const midway = mode(frame);
  if (midway === false) return { ...inactive("Outside Midway"), midway };
  if (midway && /(heroselection|strategytime)$/.test(state)) {
    const picked = decodePlayer(frame, entries, midway).hero;
    return {
      ...inactive("Waiting for gameplay"),
      midway,
      draft: picked ? { picked } : {},
    };
  }
  if (
    /(postgame|disconnect|heroselection|waitforplayerstoload|strategytime|init)$/.test(
      state,
    )
  )
    return { ...inactive("Waiting for gameplay"), midway };
  return decodePlayer(frame, entries, midway);
}

// Completed matches use the same Midway and catalog rules as live coaching.
// A post-game snapshot must never re-enable live purchasing advice.
export function finalPlayer(frame: Frame, entries: Entry[]) {
  if (
    slug(frame.map?.game_state) !== "dotagamerulesstatepostgame" &&
    slug(frame.map?.game_state) !== "postgame"
  )
    return;
  if (mode(frame) !== true) return;
  return decodePlayer(frame, entries, true);
}
function decodePlayer(
  frame: Frame,
  entries: Entry[],
  midway?: boolean,
): DecodedSignal {
  const catalog = index(entries);
  const key =
    typeof frame.hero?.name === "string"
      ? frame.hero.name
          .trim()
          .toLowerCase()
          .replace(/^npc_dota_hero_/, "")
          .replace(/^dc_|_dc$|_carnival$/g, "")
      : "";
  const heroId = count(frame.hero?.id, 9999);
  const hero = catalog.get("hero/" + slug(key || heroKeys[heroId ?? 0]));
  const out: DecodedSignal = {
    active: true,
    unknown: [],
    status: midway ? "Live · Midway" : "Mode unconfirmed",
  };
  if (midway) out.midway = true;
  if (hero) out.hero = hero.name;
  else if (key || heroId) out.unknown.push(frame.hero?.name || String(heroId));
  const match = matchId(frame.map?.matchid);
  if (match) out.match = match;
  const p = frame.player;
  const a = count(p?.gold_reliable, 9999999),
    b = count(p?.gold_unreliable, 9999999);
  const gold = count(
    frame.gold ?? p?.gold ?? (a != null && b != null ? a + b : undefined),
    9999999,
  );
  if (gold != null) out.gold = gold;
  const level = count(frame.hero?.level, 100);
  const health = count(frame.hero?.max_health, 1_000_000);
  if (level) out.level = level;
  if (health) out.health = health;
  const lives = count(
    p?.extra_lives ?? p?.lives ?? frame.hero?.extra_lives ?? frame.hero?.lives,
    99,
  );
  if (lives != null) out.lives = lives;
  equipment(frame, catalog, out);
  if (!hero) {
    out.active = false;
    out.status = key || heroId ? "Hero unavailable" : "Waiting for hero";
  }
  return out;
}
