import { fullRecipes } from "./recipes.ts";
import table from "./item-lift.json" with { type: "json" };
import antiques from "./antique-lift.json" with { type: "json" };

const values = antiques as Record<string, Record<string, number>>;
const antiqueKeys = new Set(Object.values(values).flatMap(Object.keys));
/** Win points an antique is worth to this hero at equal wealth, from
 * scripts/antiques.mjs. Undefined for one this hero rarely builds. */
export const antiqueLift = (hero: string | undefined, key: string) =>
  values[hero ?? ""]?.[key];
/** Antiques that pay off for this hero, best first. */
export const bestAntiques = (hero: string) =>
  Object.keys(values[hero] ?? {}).filter((k) => values[hero][k] >= 2);

/**
 * How a finished item leans in public round 15 games for this hero, from
 * scripts/puppet-items.mjs. Positive goes with wins. An association only.
 */
export function itemLift(hero: string | undefined, key: string) {
  // Antiques are expensive, so a plain win rate mostly shows who was rich.
  if (antiqueKeys.has(key)) {
    const points = antiqueLift(hero, key);
    return points === undefined ? undefined : points / 20;
  }
  return (table as Record<string, Record<string, number>>)[hero ?? ""]?.[key];
}
/** The same, without marking down a step towards an upgrade that does fine. */
export function offerLift(hero: string | undefined, key: string) {
  const own = itemLift(hero, key) ?? 0;
  const next = Object.entries(fullRecipes).some(
    ([k, paths]) =>
      (itemLift(hero, k) ?? -1) >= 0 && paths.some((p) => p.includes(key)),
  );
  return own < 0 && next ? 0 : own;
}
/** A small nudge, so gold, slots and the next fight still come first. */
export const itemPoints = (lift = 0) =>
  Math.max(-6, Math.min(8, Math.round(lift * 20))) || 0;
