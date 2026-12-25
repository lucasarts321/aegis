import type { Visit } from "./facts";

export type Seen = {
  /** Cards on sale, without extra lives. */
  board: string[];
  /** Names of items, augments and souvenirs owned now. */
  owned: string[];
  gold: number;
  lives?: number;
  stage?: string;
};

/** Remembers what each earlier shop of a run gave the player. */
export class Visits {
  private run = "";
  private done: Visit[] = [];
  private open?: Seen & { at: number };

  step(run: string, now: number, seen: Seen): Visit[] {
    if (run !== this.run) {
      this.run = run;
      this.done = [];
      this.open = undefined;
    }
    const kept = seen.board.filter((id) => this.open?.board.includes(id));
    // Fewer than half the cards surviving is a new shop or a reroll. Going
    // away for a minute is a new shop even when some cards return.
    if (
      this.open &&
      now - this.open.at < 60000 &&
      kept.length * 2 >= Math.max(seen.board.length, this.open.board.length)
    ) {
      this.open.at = now;
      return this.done;
    }
    if (this.open) {
      const before = this.open.owned;
      this.done = [
        ...this.done,
        {
          stage: this.open.stage ?? "unknown",
          gold: this.open.gold,
          gained: seen.owned.filter((name) => !before.includes(name)),
          livesAfter: seen.lives ?? null,
        },
      ];
    }
    this.open = { ...seen, at: now };
    return this.done;
  }
}
