import type { RescueBoard } from "./rescue-read";

// A best-effort board lists different unread parts from frame to frame. The
// encounter and its offers are what must agree.
const identity = (b: RescueBoard) =>
  JSON.stringify([
    b.npc,
    !!b.selecting,
    b.choices.map((c) => c.key ?? c.name).sort(),
  ]);
const amounts = (b: RescueBoard) =>
  new Map(b.choices.map((c) => [c.key ?? c.name, c.price ?? c.gold]));

// Undefined means no change. Null explicitly withdraws any previous cue.
export class RescueWatch {
  private seen?: {
    key: string;
    at: number;
    published: boolean;
    hover: string;
    sent?: string;
    board: RescueBoard;
    /** Last published best-effort board, kept up while a full read settles. */
    shown?: RescueBoard;
  };
  // Quotes are covered while an item is being chosen for the same service.
  private quote?: { board: RescueBoard; at: number };
  reset() {
    const active = !!this.seen;
    this.seen = undefined;
    this.quote = undefined;
    return active;
  }
  step(
    board: RescueBoard | undefined,
    at: number,
  ): RescueBoard | null | undefined {
    if (!board || !Number.isFinite(at)) {
      const active = !!this.seen;
      this.seen = undefined;
      if (this.quote && !(at - this.quote.at <= 20_000)) this.quote = undefined;
      return active ? null : undefined;
    }
    if (board.selecting) board = this.withQuote(board, at);
    // A moving tooltip should not prevent confirmation of the stationary
    // reward cards. Require a separate matching pair for a hovered item.
    const { hovered, hoveredEffect, ...staticBoard } = board;
    const key = board.unsure ? identity(board) : JSON.stringify(staticBoard),
      hover = JSON.stringify([hovered, hoveredEffect]),
      old = this.seen;
    const recent = !!old && at > old.at && at - old.at <= 1750;
    // A tooltip over a verified panel does not make it uncertain again.
    if (
      recent &&
      old.published &&
      old.board.reliable &&
      this.covers(old.board, board)
    ) {
      old.at = at;
      return;
    }
    if (!old || old.key !== key || !recent) {
      const shown =
        recent && old.shown?.npc === board.npc ? old.shown : undefined;
      this.seen = { key, at, published: false, hover, board, shown };
      return shown ? undefined : null;
    }
    old.at = at;
    const stable = hover === old.hover && hovered;
    const sent = stable ? hover : "";
    old.hover = hover;
    if (old.published && old.sent === sent) return;
    old.published = true;
    old.sent = sent;
    old.board = board;
    old.shown = board.unsure ? board : undefined;
    if (board.reliable && !board.selecting) this.quote = { board, at };
    return !hovered || stable ? board : staticBoard;
  }
  private covers(full: RescueBoard, part: RescueBoard) {
    if (
      !part.unsure ||
      part.npc !== full.npc ||
      !!part.selecting !== !!full.selecting
    )
      return false;
    const known = amounts(full);
    return [...amounts(part)].every(
      ([key, value]) =>
        known.has(key) && (value == null || value === known.get(key)),
    );
  }
  private withQuote(board: RescueBoard, at: number): RescueBoard {
    const { quote } = this;
    if (!quote || quote.board.npc !== board.npc || !(at - quote.at <= 60_000))
      return board;
    const prices = new Map(
      quote.board.choices.map((c) => [c.key ?? c.name, c.price]),
    );
    return {
      ...board,
      choices: board.choices.map((c) => {
        const price = c.price ?? prices.get(c.key ?? c.name);
        return price == null ? c : { ...c, price };
      }),
    };
  }
}
