import {
  isComplete,
  normalizeLink,
  openDotaId,
  type Build,
} from "./community.ts";
import type { Entry } from "./reference";
import { fullRecipes } from "./recipes.ts";

export type Evidence = {
  count: number;
  names: string[];
  patterns: string[];
  notes: string[];
  links: string[];
};
export const defaultDifficulty = 5;

// Compare the player's known opener to reported final loadouts. Do not guess
// a missing opener, use damage to weight a build or infer what was bought first.
export function matchBuilds(
  builds: Build[],
  hero: string,
  difficulty: number,
  opener: string,
) {
  const unique = new Set<string>();
  return builds.filter((b) => {
    if (
      !b.enabled ||
      !opener ||
      b.hero !== hero ||
      b.difficulty !== difficulty ||
      (b.opener && b.opener !== opener) ||
      !b.souvenirs.includes(opener)
    )
      return false;
    const url = normalizeLink(b.url);
    const key = openDotaId(url) ?? url;
    if (unique.has(key) || !isComplete(b)) return false;
    unique.add(key);
    return true;
  });
}
export function patterns(rows: Build[], catalog?: Iterable<Entry>) {
  if (!rows.length) return;
  const n = rows.length;
  const recurring = (field: "items" | "statsOn") => {
    const counts = new Map<string, number>();
    for (const row of rows)
      for (const name of new Set(row[field]))
        counts.set(name, 1 + (counts.get(name) ?? 0));
    return new Map(
      [...counts]
        .filter(
          ([name, hits]) =>
            hits >= 2 && hits * 2 >= n && name !== "Black King Bar",
        )
        .sort((a, b) => b[1] - a[1]),
    );
  };
  const gear = recurring("items"),
    stats = recurring("statsOn");
  const parts = new Map<string, string>();
  if (catalog) {
    for (const e of catalog) {
      if (e.collection !== "midway" || e.kind !== "item" || !gear.has(e.name))
        continue;
      for (const route of fullRecipes[e.key] ?? [])
        for (const part of route) {
          if (
            !parts.has(part) ||
            (gear.get(parts.get(part)!) ?? 0) < gear.get(e.name)!
          )
            parts.set(part, e.name);
        }
    }
  }
  const evidence: Evidence = {
    count: n,
    names: rows.map((r) => r.title || new URL(r.url).hostname),
    links: rows.map((r) => r.url),
    patterns: [
      ...[...gear].map(([name, k]) => name + " · " + k + "/" + n),
      ...[...stats].map(
        ([name, k]) => "Item Base Stats on " + name + " · " + k + "/" + n,
      ),
    ],
    notes: [],
  };
  return { gear, stats, parts, evidence };
}
