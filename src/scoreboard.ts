import type { Scan } from "./vision";

export const counts = ["damage", "boss", "kills", "taken"] as const;
export type Count = (typeof counts)[number];
export type Score = Partial<Record<Count, string>>;
export type Scoreboard = {
  match: string;
  heroes: Map<string, Score>;
  /** Where each hero’s column starts and ends on screen. */
  columns: Map<string, { from: number; to: number }>;
};
export const countNames: Record<Count, string> = {
  damage: "Damage",
  boss: "Boss damage",
  kills: "Kills",
  taken: "Damage taken",
};
type Word = Scan["words"][number];

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const middle = (w: Word) => w.y + w.h / 2;
const row = (words: Word[], at: Word) =>
  words
    .filter((w) => Math.abs(middle(w) - middle(at)) < at.h * 0.6)
    .sort((a, b) => a.x - b.x);

// Dota shows the scoreboard in its menu after Continue. Each hero has a column
// with the same labels, so read by label and never by position on screen.
export function readScoreboard(
  scan: Pick<Scan, "words">,
  heroes: string[],
): Scoreboard | undefined {
  const { words } = scan;
  let match = "";
  for (const label of words.filter((w) => letters(w.text) === "match")) {
    const line = row(words, label).filter((w) => w.x > label.x);
    if (letters(line[0]?.text ?? "") !== "id") continue;
    if (/^[1-9]\d{8,14}$/.test(line[1]?.text ?? "")) match = line[1].text;
  }
  if (!match) return;
  // "Kills" and "Deaths" stand alone at the left edge of a column.
  const deaths = words.filter((w) => letters(w.text) === "deaths");
  const columns = words
    .filter(
      (w) =>
        letters(w.text) === "kills" &&
        deaths.some((d) => d.y > w.y && Math.abs(d.x - w.x) < w.h),
    )
    .sort((a, b) => a.x - b.x);
  const gaps = columns.slice(1).map((c, i) => c.x - columns[i].x);
  const width = gaps.length ? Math.min(...gaps) : columns[0]?.h * 28;
  const found = new Map<string, Score>();
  const spans: Scoreboard["columns"] = new Map();
  for (const top of columns) {
    const column = words.filter(
      (w) => w.x >= top.x - top.h && w.x < top.x + width - top.h,
    );
    const name = heroes.find((hero) =>
      column.some((w) => {
        if (w.y > top.y || w.y < top.y - top.h * 12) return false;
        const line = row(column, w).filter((x) => x.h > top.h * 1.1);
        return letters(line.map((x) => x.text).join("")) === letters(hero);
      }),
    );
    if (!name || found.has(name)) continue;
    const score: Score = {};
    const labels = column.filter((w) => Math.abs(w.x - top.x) < top.h);
    for (const label of labels) {
      const line = row(column, label);
      const text = letters(line.map((w) => w.text).join(" "));
      const key = /^kills/.test(text)
        ? "kills"
        : /^bossdamage/.test(text)
          ? "boss"
          : /^damagetaken/.test(text)
            ? "taken"
            : /^damage/.test(text)
              ? "damage"
              : undefined;
      if (!key) continue;
      const digits = line
        .filter((w) => /^[\d.,]+$/.test(w.text))
        .map((w) => w.text)
        .join("");
      // A dropped digit breaks the grouping, so a damaged number stays blank.
      if (/^\d{1,3}(?:[.,]\d{3})*$/.test(digits))
        score[key] = digits.replace(/\D/g, "");
    }
    found.set(name, score);
    spans.set(name, { from: top.x - top.h, to: top.x + width - top.h });
  }
  return found.size ? { match, heroes: found, columns: spans } : undefined;
}

/** Keeps a number once two scans in a row agree on it. */
export class ScoreWatch {
  private last: Score = {};
  private seen = 0;
  readonly score: Score = {};
  private match: string;
  private hero: string;
  constructor(match: string, hero: string) {
    this.match = match;
    this.hero = hero;
  }
  /** True when there is nothing more to gain from this scoreboard. */
  step(board: Scoreboard | undefined) {
    const now =
      board?.match === this.match ? board.heroes.get(this.hero) : undefined;
    if (!now) {
      this.last = {};
      return Object.keys(this.score).length > 0;
    }
    this.seen++;
    for (const key of counts)
      if (now[key] !== undefined && now[key] === this.last[key])
        this.score[key] ??= now[key];
    this.last = now;
    return (
      complete(this.score) ||
      (this.seen >= 8 && Object.keys(this.score).length > 0)
    );
  }
}

const key = "scoreboards";
export function savedScores(): Record<string, Score> {
  try {
    const all = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (!all || typeof all !== "object" || Array.isArray(all)) return {};
    return Object.fromEntries(
      Object.entries(all as Record<string, Score>).filter(
        ([id, s]) =>
          /^[1-9]\d+$/.test(id) &&
          !!s &&
          Object.values(s).every((v) => /^\d{1,15}$/.test(v ?? "")),
      ),
    );
  } catch {
    return {};
  }
}
export function saveScore(match: string, score: Score) {
  const old = savedScores();
  const all = { ...old, [match]: { ...old[match], ...score } };
  localStorage.setItem(key, JSON.stringify(all));
  return all;
}
export const complete = (score?: Score) =>
  counts.every((key) => score?.[key] !== undefined);
/** Fills blanks only. A number that is already there always stays. */
export function withScore<
  T extends { matchId?: string } & Record<Count, string>,
>(run: T, scores: Record<string, Score>): T {
  const score = run.matchId ? scores[run.matchId] : undefined;
  if (!score) return run;
  const filled = { ...run };
  for (const k of counts)
    if (!filled[k] && score[k]) Object.assign(filled, { [k]: score[k] });
  return filled;
}
