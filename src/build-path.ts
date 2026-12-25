import { fullRecipes } from "./recipes.ts";
import table from "./build-path.json" with { type: "json" };

/**
 * How winning players build each hero in public Puppet King games, from
 * scripts/puppet-path.mjs. It shows what experienced players do. It is not
 * proof that a purchase causes the win.
 */
type Fits = Record<string, number>;
type Path = {
  steps: Fits[];
  end: Fits;
  lean: Record<string, Fits>;
  builds: Record<string, { end: Fits; rolls: Fits }>;
};
const paths = table as unknown as Record<string, Path>;

/** How far along a build is, by the number of equipped items. */
export const buildStep = (items: number) =>
  items <= 2 ? 0 : items <= 4 ? 1 : 2;

const above = new Map<string, string[]>();
for (const [key, routes] of Object.entries(
  fullRecipes as Record<string, readonly (readonly string[])[]>,
))
  for (const part of new Set(routes.flat()))
    above.set(part, [...(above.get(part) ?? []), key]);

export type Build = {
  /** The ability the augments go into. */
  ability: string;
  /** Augments already bought for it. */
  held: number;
  /** How far the other abilities are behind, from 0 to 1. */
  near: Record<string, number>;
  /** What the first souvenir alone would point to, when that is different. */
  instead?: string;
};
// How many augments the first souvenir's usual build is worth. One stray
// augment seldom turns a clear build around, two do.
const habit = 2.5;
const subject = (text: string) => text.split("·")[0].trim();
/**
 * The build this run is on: what winners do with the first souvenir, until the
 * player's own augments say otherwise. `held` and `bought` can list the same
 * augment, so the larger count of the two is used.
 */
export function buildOf(
  hero: string,
  opener: string | undefined,
  held: string[] = [],
  bought: string[] = [],
): Build | undefined {
  const path = paths[hero];
  if (!path?.lean) return;
  const lean = path.lean[opener ?? ""] ?? path.lean[""];
  const count = (list: string[], ability: string) =>
    list.filter((t) => t.includes("·") && subject(t) === ability).length;
  const rows = Object.keys(path.builds)
    .map((ability) => {
      const n = Math.max(count(held, ability), count(bought, ability));
      return { ability, n, v: n + ((lean[ability] ?? 0) / 100) * habit };
    })
    .sort((a, b) => b.v - a.v);
  if (!rows.length) return;
  const usual = [...rows].sort(
    (a, b) => (lean[b.ability] ?? 0) - (lean[a.ability] ?? 0),
  )[0];
  return {
    ability: rows[0].ability,
    held: rows[0].n,
    near: Object.fromEntries(
      rows.map((r) => [r.ability, r.v / (rows[0].v || 1)]),
    ),
    ...(usual.ability !== rows[0].ability ? { instead: usual.ability } : {}),
  };
}

const clamp = (n: number, most: number) => Math.max(-most, Math.min(most, n));
/**
 * How readily winners invest in this item when a shop offers it, next to the
 * hero's other cards. 0 is typical, 1 is far more often, -1 far less. A part is
 * worth what the best card it belongs to is worth, unless its card is known.
 */
export function buildFit(
  hero: string,
  key: string,
  items: number,
  build?: Build,
  card?: string,
): number | undefined {
  const path = paths[hero];
  const row = path?.steps?.[buildStep(items)];
  if (!row) return;
  const end = build && path.builds[build.ability]?.end;
  // Gear that belongs to another build of the same hero, such as spell items
  // for an attack build. Compares what both finish with.
  const lean = (k: string) => {
    if (!end) return 0;
    const goal = [k, ...(above.get(k) ?? [])].sort(
      (a, b) => (path.end[b] ?? 0) - (path.end[a] ?? 0),
    )[0];
    return clamp(
      Math.log(((end[goal] ?? 0) + 5) / ((path.end[goal] ?? 0) + 5)) / 2,
      0.6,
    );
  };
  const known = [card, key].find((k) => k && row[k] !== undefined);
  if (known) return row[known] / 10 + lean(known);
  let best: number | undefined;
  for (const next of above.get(key) ?? [])
    if (row[next] !== undefined)
      best = Math.max(best ?? -9, row[next] / 10 + lean(next));
  return best;
}

/** The same for one augment roll of an ability, by its key in public games. */
export const rollFit = (hero: string, build: Build, roll: string) => {
  const v = paths[hero]?.builds[build.ability]?.rolls[roll];
  return v === undefined ? undefined : v / 10;
};
/** And for an ability as a whole, for a roll without a record of its own. */
export function abilityFit(hero: string, build: Build, key: string) {
  const rolls = paths[hero]?.builds[build.ability]?.rolls ?? {};
  const own = Object.entries(rolls).filter(([k]) =>
    k.startsWith(key.replace(/_dc$/, "")),
  );
  return own.length
    ? own.reduce((n, [, v]) => n + v, 0) / own.length / 10
    : undefined;
}
/**
 * How much an augment for this ability helps the run, from 0 to 1. Early on
 * several abilities are still open. Later only the build and what winners add
 * to it count.
 */
export function abilityLean(hero: string, build: Build, ability: string) {
  if (ability === build.ability) return 1;
  const near = build.near[ability] ?? 0;
  return build.held > 1 ? near * 0.6 : near;
}
/** Roll keys of a build, the ones winners take most readily first. */
export function buildRolls(hero: string, build: Build) {
  return Object.entries(paths[hero]?.builds[build.ability]?.rolls ?? {})
    .filter(([, v]) => v > 0)
    .map(([k]) => k);
}
/**
 * What to look for after a first souvenir: the ability winners build with it,
 * the augments they take for that ability and the gear they end with.
 * `labels` names the augments, such as "Flak Cannon · Max attacks".
 */
export function buildAhead(
  hero: string,
  opener: string,
  labels: Map<string, string>,
) {
  const build = buildOf(hero, opener);
  if (!build) return;
  const augments = buildRolls(hero, build).flatMap((key) => {
    const [ability, effect] = (labels.get(key) ?? "").split(" · ");
    return ability === build.ability && effect
      ? [
          effect
            .split(" / ")[0]
            .replace(/ \(.*/, "")
            .toLowerCase()
            .replace("additional", "extra"),
        ]
      : [];
  });
  return {
    ability: build.ability,
    /** Another ability at least a quarter of those winners built instead. */
    other: Object.entries(paths[hero].lean[opener] ?? {}).find(
      ([k, share]) => k !== build.ability && share >= 25,
    )?.[0],
    augments: [...new Set(augments)].slice(0, 3),
    gear: endGear(hero, build).slice(0, 3),
  };
}
/** Share of winning runs that finish with this item, from 0 to 1. */
export const endShare = (hero: string, key: string, build?: Build) =>
  ((build ? paths[hero]?.builds[build.ability]?.end : undefined) ??
    paths[hero]?.end ??
    {})[key] / 100 || 0;
/**
 * A finished item is rare early because of its price. One that fits today's
 * gold and that winners often end with is never a strange buy.
 */
export function shopFit(
  hero: string,
  item: { key: string; cost?: number | null },
  gold: number,
  items: number,
  build?: Build,
  card?: string,
) {
  const fit = buildFit(hero, item.key, items, build, card);
  return fit !== undefined &&
    item.cost != null &&
    item.cost <= gold &&
    endShare(hero, item.key, build) >= 0.15
    ? Math.max(fit, 0.3)
    : fit;
}
/** What winning runs of a build finish with, most common first. */
export const endGear = (hero: string, build?: Build) =>
  Object.keys(
    (build ? paths[hero]?.builds[build.ability]?.end : undefined) ??
      paths[hero]?.end ??
      {},
  );
