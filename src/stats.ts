import data from "./hero-stats.json" with { type: "json" };
import table from "./stat-targets.json" with { type: "json" };

// What a build adds up to, and whether that is enough for this hero. Numbers
// come from the game's own files; what is enough comes from public runs.
export type Stat = "health" | "armor" | "magic" | "damage" | "speed";
export type Sheet = Record<Stat, number>;
type Pair = [base: number, perLevel: number];
type HeroBase = {
  str: Pair;
  agi: Pair;
  int: Pair;
  main: "str" | "agi" | "int" | "all";
  armor: number;
  magic: number;
  damage: number;
  speed: number;
  swing: number;
  ranged?: boolean;
};
type Adds = Partial<
  Record<Stat | "str" | "agi" | "int" | "main" | "melee" | "ranged", number>
>;
const heroes = data.heroes as unknown as Record<string, HeroBase>;
const items = data.items as Record<string, Adds>;

/** Hero and item stats at a level. Augments and account upgrades are not
 * part of it, so the real numbers are usually a little higher. */
export function sheet(
  hero: string,
  level: number,
  keys: Iterable<string>,
): Sheet | undefined {
  const h = heroes[hero];
  if (!h || !(level >= 0)) return;
  const at = ([base, gain]: Pair) => base + gain * Math.max(0, level - 1);
  const own = { str: at(h.str), agi: at(h.agi), int: at(h.int) };
  const sum = { health: 0, armor: 0, damage: 0, speed: 0 };
  let taken = 1 - h.magic / 100;
  for (const key of keys) {
    const adds = items[key];
    if (!adds) continue;
    for (const k of ["str", "agi", "int"] as const) own[k] += adds[k] ?? 0;
    own[h.main === "all" ? "str" : h.main] += adds.main ?? 0;
    for (const k of ["health", "armor", "damage", "speed"] as const)
      sum[k] += adds[k] ?? 0;
    sum.damage += adds[h.ranged ? "ranged" : "melee"] ?? 0;
    taken *= 1 - (adds.magic ?? 0) / 100;
  }
  taken *= 1 - own.int / 1000;
  return {
    health: Math.round(120 + own.str * 22 + sum.health),
    armor: Math.floor(h.armor + own.agi / 6 + sum.armor),
    magic: Math.round(100 * (1 - taken)),
    damage: Math.round(
      h.damage +
        sum.damage +
        (h.main === "all" ? (own.str + own.agi + own.int) * 0.45 : own[h.main]),
    ),
    speed: Math.round(h.speed + own.agi + sum.speed),
  };
}

/** Magic resistance from items alone, in percent. */
export function magicFrom(keys: Iterable<string>) {
  let taken = 1;
  for (const key of keys) taken *= 1 - (items[key]?.magic ?? 0) / 100;
  return Math.round(100 * (1 - taken));
}

type Band = {
  from: number;
  to: number;
  stats: Partial<Record<Stat, number>>;
  /** Resistance items made no real difference here. */
  idle?: boolean;
};
/** `low` and `fine` list one value per level, starting at level 1. */
type Target = {
  runs: number;
  low: Partial<Record<Stat, number[]>>;
  fine: Partial<Record<Stat, number[]>>;
  bands: Band[];
};
const targets = table as unknown as Record<string, Target>;

export type Check = {
  stat: Stat;
  value: number;
  /** Read from the screen or the live feed instead of added up. */
  real: boolean;
  low: number;
  fine: number;
  /** Win rate, in points, between runs high and low in it at equal gold. */
  weight: number;
  state: "low" | "ok" | "fine";
};
export type StatCheck = {
  level: number;
  checks: Check[];
  /** Public runs of this hero gain nothing from resistance items here. */
  skipMagic: boolean;
};
export function checkStats(
  hero: string,
  level: number | undefined,
  keys: Iterable<string>,
  real: Partial<Sheet> = {},
): StatCheck | undefined {
  const t = targets[hero];
  if (!t || !level) return;
  const sum = sheet(hero, level, keys);
  const band =
    t.bands.find((b) => level >= b.from && level <= b.to) ?? t.bands.at(-1);
  if (!sum || !band) return;
  const pick = (list: number[] | undefined) =>
    list?.[Math.min(level, list.length) - 1];
  const checks: Check[] = [];
  for (const [stat, weight] of Object.entries(band.stats) as [Stat, number][]) {
    const low = pick(t.low[stat]),
      fine = pick(t.fine[stat]);
    if (low === undefined || fine === undefined) continue;
    // A digit lost on the way makes a number nobody has at this level.
    const seen = real[stat];
    const trusted =
      seen !== undefined &&
      seen >= sum[stat] * 0.8 &&
      seen <= sum[stat] * 4 + 40;
    const value = trusted ? seen : sum[stat];
    checks.push({
      stat,
      value,
      real: trusted,
      low,
      fine,
      weight,
      state: value < low ? "low" : value < fine ? "ok" : "fine",
    });
  }
  return { level, checks, skipMagic: !!band.idle };
}

const names: Record<Stat, string> = {
  health: "Health",
  armor: "Armor",
  magic: "Magic resistance",
  damage: "Attack damage",
  speed: "Attack speed",
};
const show = (stat: Stat, n: number) =>
  n.toLocaleString("en-US") + (stat === "magic" ? "%" : "");
/** The one gap most worth closing, in one line. Nothing when all is well. */
export function statLine(hero: string, s: StatCheck | undefined) {
  const worst = s?.checks
    .filter((c) => c.real && c.state === "low")
    .sort(
      (a, b) =>
        b.weight * (1 - b.value / b.fine) - a.weight * (1 - a.value / a.fine),
    )[0];
  if (!s || !worst) return;
  // Most winners go without it, so this one can't speak for all of them.
  if (worst.stat === "magic")
    return (
      "Magic resistance is low: " +
      worst.value +
      "%. " +
      hero +
      " runs that raised it to about " +
      worst.fine +
      "% won more often."
    );
  return (
    names[worst.stat] +
    " is low: " +
    show(worst.stat, worst.value) +
    ". Winning " +
    hero +
    " runs have around " +
    show(worst.stat, worst.fine) +
    " at level " +
    s.level +
    "."
  );
}
/** Points for an item that closes a real gap, small enough that the build
 * still comes first. */
export function gapPoints(s: StatCheck, adds: Sheet) {
  let points = 0,
    best = 0,
    reason = "";
  for (const c of s.checks) {
    // Souvenirs and augments add stats the sum doesn't know about, so only a
    // number from the game itself proves a gap.
    if (!c.real || c.state !== "low" || adds[c.stat] <= 0) continue;
    const share = Math.min(1, adds[c.stat] / (c.fine - c.value));
    const n = Math.min(10, c.weight * 1.5) * share;
    points += n;
    if (n > best) {
      best = n;
      reason =
        "Adds " +
        show(c.stat, adds[c.stat]) +
        " " +
        names[c.stat].toLowerCase() +
        ", which you’re low on.";
    }
  }
  return { points: Math.round(Math.min(12, points)), reason };
}

/** The low stat an item does most for, if it closes a real part of the gap.
 * `basket` is what the other purchases already add. */
export function closes(
  s: StatCheck | undefined,
  adds: Sheet | undefined,
  basket: Sheet | undefined,
) {
  let best: { worth: number; reason: string } | undefined;
  if (!s || !adds) return;
  for (const c of s.checks) {
    // Only a number read from the game proves a gap.
    if (!c.real || adds[c.stat] <= 0) continue;
    const now = c.value + (basket?.[c.stat] ?? 0);
    if (now >= c.low) continue;
    const share = Math.min(1, adds[c.stat] / (c.fine - now));
    if (share < 0.25) continue;
    const worth = c.weight * share;
    if (worth > (best?.worth ?? 0))
      best = {
        worth,
        reason:
          names[c.stat] +
          " is low (" +
          show(c.stat, now) +
          ", winners have " +
          show(c.stat, c.fine) +
          "). Adds " +
          show(c.stat, adds[c.stat]) +
          ".",
      };
  }
  return best;
}

/** What buying an item changes, counting the parts it uses up. */
export function gain(
  hero: string,
  level: number,
  keys: string[],
  bought: string,
  used: Iterable<string> = [],
) {
  const left = [...keys];
  for (const key of used) {
    const i = left.indexOf(key);
    if (i >= 0) left.splice(i, 1);
  }
  const before = sheet(hero, level, keys),
    after = sheet(hero, level, [...left, bought]);
  if (!before || !after) return;
  const out = {} as Sheet;
  for (const k of Object.keys(before) as Stat[]) out[k] = after[k] - before[k];
  return out;
}
