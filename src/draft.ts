// The hero pick screen: which heroes can still be picked, and who fits best.
// The game feed says when picking starts but nothing about the other players,
// so the row of portraits at the bottom is read from the screen.
import type { Entry } from "./reference";
import type { Scan } from "./vision";
import table from "./draft-book.json" with { type: "json" };

export type DraftRead = {
  /** Free to pick now. */
  open: string[];
  /** Picked by a teammate. */
  taken: string[];
  /** Not unlocked on this account. */
  locked: string[];
};
type Pixels = {
  width: number;
  height: number;
  data: ArrayLike<number>;
};
type State = "open" | "taken" | "locked";

// Measured on a 1440 pixel high screen. Each group starts under its heading,
// and Valve sorts the portraits by the hero's internal name.
const groups = ["Strength", "Agility", "Intelligence", "Universal"] as const;
const cell = { left: -39, top: 27, width: 74, height: 106, step: 86 };

/** Valve's order of the portraits under one heading. */
export function rowOf(heroes: Entry[], group: string) {
  return heroes
    .filter((e) => e.category === group)
    .sort((a, b) => (a.key < b.key ? -1 : 1));
}

function patch(img: Pixels, x: number, y: number, w: number, h: number) {
  let light = 0,
    color = 0,
    n = 0,
    pale = 0;
  const right = Math.min(img.width, Math.round(x + w)),
    bottom = Math.min(img.height, Math.round(y + h));
  for (let row = Math.max(0, Math.round(y)); row < bottom; row++)
    for (let col = Math.max(0, Math.round(x)); col < right; col++) {
      const i = (row * img.width + col) * 4,
        r = img.data[i],
        g = img.data[i + 1],
        b = img.data[i + 2],
        max = Math.max(r, g, b),
        min = Math.min(r, g, b);
      light += max;
      color += max - min;
      if (min > 130) pale++;
      n++;
    }
  return n
    ? { light: light / n, color: color / n, pale: pale / n }
    : { light: 0, color: 0, pale: 0 };
}

/** Reads one frame. A portrait under the mouse grows over its neighbors, and
 * those are left out rather than guessed. */
export function readDraft(
  scan: Pick<Scan, "width" | "height" | "words">,
  img: Pixels,
  heroes: Entry[],
): Map<string, State> | undefined {
  const unit = scan.height / 1440,
    zoom = img.width / scan.width;
  const heads = groups.map((group) =>
    scan.words.find(
      (w) =>
        w.text.toLowerCase() === group.toLowerCase() &&
        w.y > scan.height * 0.6 &&
        w.h < 40 * unit,
    ),
  );
  const seen = heads.filter((h) => h !== undefined);
  // Hero cards in the menu use the same words, never on one line.
  if (
    seen.length < 3 ||
    seen.some((h) => Math.abs(h.y - seen[0].y) > 12 * unit)
  )
    return;
  const out = new Map<string, State>();
  groups.forEach((group, g) => {
    const head = heads[g];
    if (!head) return;
    const top = head.y + head.h / 2 + cell.top * unit;
    const at = (x: number, y: number, w: number, h: number) =>
      patch(img, x * zoom, y * zoom, w * zoom, h * zoom);
    rowOf(heroes, group).forEach((hero, i) => {
      const left = head.x + (cell.left + i * cell.step) * unit;
      // The strips beside a portrait are nearly black unless a larger one,
      // or the frame of the chosen one, covers them.
      const strip = (x: number) =>
        at(x + 3 * unit, top + 10 * unit, 6 * unit, 86 * unit).light;
      if (
        strip(left - 12 * unit) > covered ||
        strip(left + cell.width * unit) > covered
      )
        return;
      const face = at(
        left + 8 * unit,
        top + 8 * unit,
        (cell.width - 16) * unit,
        (cell.height - 16) * unit,
      );
      const lock = at(left + 27 * unit, top + 47 * unit, 20 * unit, 18 * unit);
      out.set(
        hero.name,
        face.color > colorful ? "open" : lock.pale > 0.5 ? "locked" : "taken",
      );
    });
  });
  return out.size ? out : undefined;
}
const covered = 48,
  colorful = 22;

/** Adds up the frames of one draft. Two frames in a row have to agree. */
export class DraftWatch {
  private last = new Map<string, State>();
  private sure = new Map<string, State>();
  step(frame: Map<string, State>): DraftRead | undefined {
    for (const [name, state] of frame) {
      if (this.last.get(name) === state) this.sure.set(name, state);
      this.last.set(name, state);
    }
    if (!this.sure.size) return;
    const names = (state: State) =>
      [...this.sure].filter(([, s]) => s === state).map(([n]) => n);
    return {
      open: names("open"),
      taken: names("taken"),
      locked: names("locked"),
    };
  }
}

const strength = table.heroes as Record<string, number>;
const pairs = table.pairs as Record<string, Record<string, number>>;
export const pairWith = (a: string, b: string) =>
  pairs[a]?.[b] ?? pairs[b]?.[a] ?? 0;
const chance = (x: number) => 1 / (1 + Math.exp(-table.base - x));

export type DraftPick = {
  name: string;
  /** Wins among public runs with equal account upgrades. */
  rate: number;
  needed: boolean;
  /** The picked teammate this hero does clearly better with, and by how much. */
  mate?: { name: string; gain: number };
};
/** Points of win rate from a teammate that are worth a mention. */
const notable = 0.015;

/** Heroes that can be picked now, best first. A hero without a win comes
 * before every finished one, because only those move the courier forward. */
export function draftPicks(
  heroes: string[],
  won: (name: string) => boolean,
  read?: DraftRead,
  knownLocked: string[] = [],
): DraftPick[] {
  const team = read?.taken ?? [];
  const out = new Set([...team, ...(read?.locked ?? []), ...knownLocked]);
  // This frame's own word beats what an earlier match said.
  for (const name of read?.open ?? []) out.delete(name);
  return heroes
    .filter((name) => !out.has(name) && name in strength)
    .map((name) => {
      const own = strength[name],
        with_ = team.reduce((n, t) => n + pairWith(name, t), 0),
        rate = chance(own + with_);
      const mate = team
        .map((t) => ({
          name: t,
          gain: chance(own + pairWith(name, t)) - chance(own),
        }))
        .sort((a, b) => b.gain - a.gain)[0];
      return {
        name,
        rate,
        needed: !won(name),
        ...(mate && mate.gain >= notable ? { mate } : {}),
      };
    })
    .sort(
      (a, b) =>
        +b.needed - +a.needed ||
        b.rate - a.rate ||
        a.name.localeCompare(b.name),
    );
}

const percent = (n: number) => Math.round(n * 100) + "%";
export function pickReason(p: DraftPick, team: string[], all: boolean) {
  const need = p.needed && !all ? "You still need this win. " : "";
  return (
    need +
    `Public runs win about ${percent(p.rate)} of the time with ${p.name}` +
    (team.length ? " and these teammates" : "") +
    "." +
    (p.mate ? ` ${p.name} does well next to ${p.mate.name}.` : "")
  );
}

const lockedKey = "heroesLocked";
/** Heroes with a padlock the last time the pick screen was read. */
export function lockedHeroes(): string[] {
  try {
    const names = JSON.parse(localStorage.getItem(lockedKey) ?? "[]");
    return Array.isArray(names) ? names.filter((n) => n in strength) : [];
  } catch {
    return [];
  }
}
export function rememberLocked(read: DraftRead) {
  // A teammate's pick turns gray either way, so only an open one is proof.
  const free = new Set(read.open);
  const names = [
    ...new Set([...lockedHeroes().filter((n) => !free.has(n)), ...read.locked]),
  ].sort();
  try {
    localStorage.setItem(lockedKey, JSON.stringify(names));
  } catch {
    // The next draft reads them again.
  }
  return names;
}
