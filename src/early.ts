import table from "./first-skills.json" with { type: "json" };

// What public runs show about the first shops. At the same hero, level, gold
// and deaths, runs with more items won more often and died less. Runs without a
// spare life did as well as the rest until about level 8.
const FILL_UNTIL = 12,
  LIVES_FROM = 8;
/** Leaves one slot open for the next real purchase. */
export const FILL_SLOTS = 5;
export const FILL_PRICE = 1000;
// Invoker is the one hero whose runs showed no gain from more items.
export const fillsSlots = (hero: string, level: number | undefined) =>
  !!level && level <= FILL_UNTIL && hero !== "Invoker";
export const livesCanWait = (level: number | undefined) =>
  !!level && level < LIVES_FROM;

// Nearly every run gains at least this much between two early shops.
const income = 700;
/** Gold free for cheap items. Whatever is being saved for must not slip to a
 * later shop because of them. */
export function fillBudget(left: number, goal?: number) {
  if (goal === undefined || goal <= left)
    return goal === undefined ? left : left - goal;
  const shops = Math.ceil((goal - left) / income);
  return Math.min(left, shops * income - (goal - left));
}

type Skills = { start?: string; max?: string; avoid?: string };
const skills = table as Record<string, Skills>;
/** One line on which ability to take first, where public runs are clear. */
export function skillLine(hero: string, level: number | undefined) {
  const s = skills[hero];
  if (!s || !level || level > 6) return;
  if (level === 1 && s.start) return "Skill " + s.start + " first.";
  if (s.max)
    return (
      "Max " + s.max + " first" + (s.avoid ? ", not " + s.avoid : "") + "."
    );
}
