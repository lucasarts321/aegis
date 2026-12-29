// Final damage of a finished run next to winning players of the same hero.
// The book holds the scoreboard's own counts in thousands, smallest first, from
// public Puppet King runs (scripts/damage-book.mjs). A replay's combat log and
// Dota's event results agree on them, and boss damage covers every boss.
import type { JournalRun } from "./run-journal";
import book from "./damage-book.json" with { type: "json" };

type Hero = { win: number[]; boss: number[]; loss: number[] };
export type Compared = {
  key: "damage" | "boss";
  yours: number;
  /** Winning players of this hero, how many dealt less, and their middle. */
  of: number;
  below: number;
  middle: number;
  /** The middle of players who lost at the last boss. */
  lost?: number;
  verdict: string;
};

// 98 of 100 players who lost at the last boss were level 25 or higher, and few
// who lost earlier were. A shorter run has less damage whatever the build.
const lastBoss = 25;
const middle = (rows: number[]) => rows[rows.length >> 1] * 1000;

function compare(key: Compared["key"], yours: number, rows: number[]) {
  const of = rows.length;
  const below = rows.filter((n) => n * 1000 < yours).length;
  const verdict =
    below === 0
      ? `Less than all ${of} winners`
      : below === of
        ? `More than all ${of} winners`
        : `More than ${below} of ${of} winners`;
  return { key, yours, of, below, middle: middle(rows), verdict };
}

export function damageCheck(
  run: Pick<JournalRun, "hero" | "outcome" | "damage" | "boss" | "level">,
): Compared[] {
  const hero = (book as Record<string, Hero>)[run.hero];
  const won = run.outcome === "Win";
  if (
    !hero ||
    (!won && (run.outcome !== "Loss" || (run.level ?? 0) < lastBoss))
  )
    return [];
  const out: Compared[] = [];
  if (run.damage)
    out.push({
      ...compare("damage", Number(run.damage), hero.win),
      ...(won ? {} : { lost: middle(hero.loss) }),
    });
  if (run.boss) out.push(compare("boss", Number(run.boss), hero.boss));
  return out;
}
