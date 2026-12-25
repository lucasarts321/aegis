import type { Book } from "./intelligence";
import { roleFor, type Role } from "./context.ts";
import { nextHeroes, type NextHero } from "./hero-facts.ts";

export type Suggestion = NextHero & { why: string };
type Played = { hero: string; outcome: string };

/** Wins needed before Aegis says what the player is good at. */
const known = 3;
/** How much a hero gains when every win so far came from its kind. */
const taste = 0.12;
const also: Record<Role, string> = {
  tank: "is another front-liner",
  wave: "also clears waves",
  boss: "also melts bosses",
  damage: "also deals steady damage",
};
const list = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : names.slice(0, -1).join(", ") + " and " + names.at(-1);
const percent = (n: number) => Math.round(n * 100) + "%";

/** Heroes to play next, best first: how often public runs win with them, and
 * how close they are to the heroes this player already wins with. This only
 * orders the home screen. It never reaches the shop advice. */
export function suggestions(
  book: Book | undefined,
  heroes: string[],
  won: (name: string) => boolean,
  runs: Played[] = [],
): Suggestion[] {
  const winners = heroes.filter(won);
  // The newest wins say the most, so they are named first.
  const order = [
    ...new Set([
      ...runs.filter((r) => r.outcome === "Win").map((r) => r.hero),
      ...winners,
    ]),
  ];
  const kin = (name: string) =>
    order.filter((w) => w !== name && roleFor(w) === roleFor(name));
  const score = (row: NextHero) =>
    (row.rate ?? 0) +
    (winners.length >= known
      ? (taste * kin(row.name).length) / winners.length
      : 0);
  return nextHeroes(book, heroes, won)
    .map((row) => {
      const near = kin(row.name),
        tries = runs.filter(
          (r) => r.hero === row.name && r.outcome === "Loss",
        ).length,
        rate =
          row.rate === undefined
            ? "Not enough public runs yet to say how often it wins."
            : "Public runs win " + percent(row.rate) + " of the time.";
      const mine =
        tries && !won(row.name)
          ? `You’ve tried ${row.name} ${tries === 1 ? "once" : tries + " times"} and still need the win. `
          : winners.length >= known && near.length > 1
            ? `You’ve won with ${list(near.slice(0, 3))}, and ${row.name} ${also[roleFor(row.name)]}. `
            : "";
      return { ...row, why: mine + rate };
    })
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

/** Heroes good enough to suggest, and how many to wait before a repeat. */
const pool = 12,
  rest = 6;
const key = "heroesShown";
function shown(): string[] {
  try {
    const names = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(names) ? names : [];
  } catch {
    return [];
  }
}
export function remember(name: string) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify([name, ...shown().filter((n) => n !== name)].slice(0, 20)),
    );
  } catch {
    // The next visit may repeat a hero.
  }
}
/** A different hero each time, leaning to the best ones. `last` is the hero
 * just played, which is never the next suggestion. */
export function surprise(
  rows: { name: string }[],
  last?: string,
  seen = shown(),
  random = Math.random,
): string | undefined {
  const top = rows.slice(0, pool).map((r) => r.name);
  // Wait for fewer heroes when few are left.
  const recent = seen.slice(0, Math.min(rest, top.length - 1));
  const fresh = top.filter((n) => !recent.includes(n) && n !== last);
  const from = fresh.length ? fresh : top;
  let spot = (random() * (from.length * (from.length + 1))) / 2;
  return from.find((_, i) => (spot -= from.length - i) < 0) ?? from[0];
}
