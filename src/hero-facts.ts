import type { Book } from "./intelligence";
import table from "./item-lift.json" with { type: "json" };

export type Opener = { name: string; runs: number; rate: number };
/** Enough public runs that one lucky evening can’t decide the order. */
const enough = 200;
/** First souvenirs by how often public runs with them were won. */
export function openers(book: Book | undefined, hero: string, top = 3) {
  const rows = (book?.cohorts ?? [])
    .filter((c) => c.hero === hero)
    .map((c) => ({ name: c.opener, runs: c.wins + c.losses, wins: c.wins }));
  const runs = rows.reduce((n, r) => n + r.runs, 0);
  const rate = runs ? rows.reduce((n, r) => n + r.wins, 0) / runs : 0;
  const best: Opener[] = rows
    .filter((r) => r.runs >= enough)
    .map((r) => ({ name: r.name, runs: r.runs, rate: r.wins / r.runs }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, top);
  return { runs, rate, best };
}
/** Runs that pull a small sample toward the hero's average. */
const prior = 100;
/** How often public runs with this hero and first souvenir were won. `value`
 * is the rate to rank by, held close to the average when runs are few. */
export function openerRecord(book: Book, hero: string, name: string) {
  const { runs: total, rate: average } = openers(book, hero, 0);
  if (!total) return;
  const c = book.cohorts.find((x) => x.hero === hero && x.opener === name);
  const wins = c?.wins ?? 0,
    runs = wins + (c?.losses ?? 0);
  return {
    runs,
    average,
    rate: runs ? wins / runs : 0,
    value: (wins + prior * average) / (runs + prior),
    solid: runs >= enough,
    /** How far luck alone usually moves the record. */
    error: Math.sqrt((average * (1 - average)) / (runs + prior)),
  };
}
/** Finished items seen more in this hero’s wins than losses, best first. */
export function winningItems(hero: string, top = 6) {
  return Object.entries(
    (table as Record<string, Record<string, number>>)[hero] ?? {},
  )
    .filter(([, lift]) => lift >= 0.05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([key]) => key);
}

export type NextHero = { name: string; rate?: number };
/** Heroes without a win yet, the ones public runs win with most often first.
 * With every hero done it ranks them all. */
export function nextHeroes(
  book: Book | undefined,
  heroes: string[],
  won: (name: string) => boolean,
): NextHero[] {
  const left = heroes.filter((name) => !won(name));
  return (left.length ? left : heroes)
    .map((name) => {
      const { runs, rate } = openers(book, name, 0);
      return { name, ...(runs >= enough ? { rate } : {}) };
    })
    .sort(
      (a, b) => (b.rate ?? 0) - (a.rate ?? 0) || a.name.localeCompare(b.name),
    );
}
