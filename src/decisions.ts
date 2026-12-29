// The training log. Every shop and NPC panel is saved with its screen, what
// Aegis read, what it advised and what changed afterwards, which shows what the
// player chose. A screen Aegis can't read is saved with the reason.
//
// Fights are not saved. To go back to saving only the problems, set
// `saveEverything` to false.
import type { RescueBoard } from "./rescue-read";
import type { Reading } from "./vision";

export const saveEverything = true;

export type Panel = {
  kind: "shop" | "souvenir" | "npc" | "draft" | "unknown";
  status: "read" | "partial" | "unread";
  /** The same panel keeps its key from frame to frame. */
  key: string;
  reason?: string;
  read?: unknown;
};
/** What the game feed says the player has. */
export type Belongings = {
  gold?: number;
  lives?: number;
  gear?: string[];
};
type Change = { at: number } & {
  [K in keyof Belongings]?: [Belongings[K], Belongings[K]];
};
export type Backend = {
  note(n: {
    session: number;
    frame?: number;
    kind: Panel["kind"];
    status: Panel["status"];
    reason?: string;
    read?: unknown;
  }): Promise<number>;
  update(u: {
    id: number;
    frame?: number;
    advice?: unknown;
    outcome?: unknown;
  }): Promise<unknown>;
};
type Row = {
  id: Promise<number | undefined>;
  panel: Panel;
  frame?: number;
  closed?: number;
  advice?: string;
  changes: Change[];
};

// The feed reports a purchase a moment after the panel reacts to it.
const settle = 6000;
// A screen that stays unreadable is saved again, because the first picture can
// be a fade or a tooltip that moved on.
const again = 5000;
const pictures = 3;

export class DecisionLog {
  private session = 0;
  private row?: Row;
  private have?: Belongings;
  private frame?: number;
  private latest?: unknown;
  private repeats = new Map<string, { at: number; count: number }>();
  private readonly backend: Backend;
  private readonly all: boolean;
  constructor(backend: Backend, all = saveEverything) {
    this.backend = backend;
    this.all = all;
  }

  /** Call for every scanned frame, before anything else about it. */
  scanned(session: number, frame: number | undefined) {
    this.enter(session);
    this.frame = frame;
  }
  private enter(session: number) {
    if (session === this.session) return;
    this.session = session;
    this.row = undefined;
    this.have = undefined;
    this.frame = undefined;
    this.repeats.clear();
  }
  /** A panel is on screen in the current frame. */
  seen(panel: Panel, at: number) {
    if (this.session <= 0) return;
    const { row } = this;
    const same =
      row &&
      row.closed === undefined &&
      row.panel.key === panel.key &&
      row.panel.status === panel.status;
    if (same) row.frame = this.frame;
    if (panel.status === "read") {
      if (!same && this.all) this.open(panel);
      return;
    }
    const id = panel.status + panel.key + (panel.reason ?? "");
    const past = this.repeats.get(id);
    if (past && (past.count >= pictures || at - past.at < again)) return;
    this.repeats.set(id, { at, count: (past?.count ?? 0) + 1 });
    this.open(panel);
  }
  /** The panel seen last is still up in the current frame. */
  still() {
    if (this.row && this.row.closed === undefined) this.row.frame = this.frame;
  }
  /** The panel is gone. Its last frame often shows the chosen card. */
  left(at: number) {
    const { row } = this;
    if (!row || row.closed !== undefined) return;
    this.keepAdvice(row);
    row.closed = at;
    if (row.panel.kind === "npc" || row.panel.kind === "souvenir")
      this.send(row, { frame: row.frame });
  }
  advised(advice: unknown) {
    const { row } = this;
    this.latest = advice;
    if (!row || row.closed !== undefined) return;
    const text = JSON.stringify(advice);
    if (row.advice === text) return;
    row.advice = text;
    this.send(row, { advice });
  }
  has(session: number, now: Belongings, at: number) {
    this.enter(session);
    const before = this.have;
    this.have = { ...before, ...defined(now) };
    if (!before || this.session <= 0) return;
    const change: Change = { at };
    for (const k of ["gold", "lives", "gear"] as const)
      if (
        before[k] !== undefined &&
        JSON.stringify(before[k]) !== JSON.stringify(this.have[k])
      )
        Object.assign(change, { [k]: [before[k], this.have[k]] });
    if (Object.keys(change).length < 2) return;
    const { row } = this;
    if (row && (row.closed === undefined || at - row.closed < settle)) {
      row.changes.push(change);
      this.send(row, { outcome: row.changes });
    } else if (change.gold && change.gold[1]! < change.gold[0]!)
      // The only sure sign of a shop that was missed altogether.
      this.seen(
        {
          kind: "unknown",
          status: "unread",
          key: "spent" + at,
          reason: `Gold went from ${change.gold[0]} to ${change.gold[1]} with no shop or NPC on screen that Aegis could read.`,
          read: { change },
        },
        at,
      );
  }
  /** Advice that did not change after the panel opened still belongs to it. */
  private keepAdvice(row?: Row) {
    if (row && row.closed === undefined && !row.advice)
      this.advised(this.latest);
  }
  private open(panel: Panel) {
    this.keepAdvice(this.row);
    const { key: _, ...rest } = panel;
    const { frame } = this;
    this.row = {
      panel,
      frame,
      changes: [],
      id: this.backend
        .note({ session: this.session, ...rest, ...(frame ? { frame } : {}) })
        .catch(() => undefined),
    };
  }
  private send(
    row: Row,
    u: { frame?: number; advice?: unknown; outcome?: unknown },
  ) {
    // The log must never get in the way of the coach, so failures stay quiet.
    void row.id
      .then((id) => id && this.backend.update({ id, ...u }))
      .catch(() => {});
  }
}
const defined = (b: Belongings) =>
  Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));

/** A shop or souvenir screen as the reader returned it. */
export function offersPanel(
  r: Reading,
  status: Panel["status"],
  reason?: string,
): Panel {
  return {
    kind: r.round,
    status,
    key:
      status !== "unread"
        ? r.offers
            .map((o) => o.id + ":" + o.price + ":" + (o.effect ?? ""))
            .sort()
            .join("|")
        : r.round + status,
    ...(reason ? { reason } : {}),
    read: r,
  };
}
export function npcPanel(b: RescueBoard): Panel {
  return {
    kind: "npc",
    status: b.reliable ? "read" : "partial",
    key: JSON.stringify([
      b.npc,
      !!b.selecting,
      b.choices.map((c) => c.key ?? c.name),
    ]),
    ...(b.reliable
      ? {}
      : { reason: "Not read: " + (b.unsure ?? ["some cards"]).join(", ") }),
    read: b,
  };
}
/** Words that only a shop shows, on a screen nothing recognized. */
export function looksLikeShop(words: { text: string }[]) {
  const count = (re: RegExp) => words.filter((w) => re.test(w.text)).length;
  return (
    count(/^total:?$/i) > 1 || (count(/^reroll$/i) > 0 && count(/^shop$/i) > 0)
  );
}
