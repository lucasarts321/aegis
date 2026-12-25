import type { ShopPlan } from "./shop-plan";

// How a shop plan is worded and ticked off on screen. It never changes what the
// planner decided.
const words = ["", "one", "two", "three", "four", "five", "six"];
const start = (t: string) => t[0].toUpperCase() + t.slice(1);
type Step = Pick<ShopPlan["steps"][number], "kind" | "name" | "cost" | "note">;
type Plan = Pick<ShopPlan, "headline" | "bank" | "unread" | "doubt"> & {
  steps: Step[];
};
/** The shape of the plan in one line: "Two buys, then a free reroll". */
export function planTitle(plan: Plan, bought = 0) {
  const buys = plan.steps.filter(
    (s) =>
      s.kind === "buy" ||
      (s.kind === "life" && s.note !== "If nothing better turns up."),
  ).length;
  if (!buys || plan.doubt) return plan.headline;
  const count =
    (words[buys] ?? String(buys)) +
    (bought ? " more" : "") +
    (buys > 1 ? " buys" : " buy");
  const reroll = plan.steps.find((s) => s.kind === "reroll");
  const tail = reroll
    ? reroll.cost
      ? ", then reroll for " + reroll.cost.toLocaleString("en-US")
      : ", then a free reroll"
    : /^Bank /.test(plan.bank ?? "")
      ? ", then save"
      : "";
  return (
    (plan.steps[0].kind === "pin"
      ? "Pin first, " + (tail ? "" : "then ") + count
      : start(count)) + tail
  );
}
/** "Bank 725 toward X (3,868)." as people say it. */
export const plainBank = (text: string) =>
  text
    .replace(/^Bank ([\d,]+) toward /, "Save the last $1 for ")
    .replace(/, bank ([\d,]+) toward /, ", save $1 for ");

/** A planner note as a short title and what is behind it. */
export function plainNote(text: string): { title: string; text?: string } {
  const card =
    /^(?:(.+?) · [\d,]+ gold\. )?(.+?)\. Only a penalty is confirmed\. Check the full card\.$/.exec(
      text,
    );
  if (card)
    return {
      title: card[1] ? "Check the " + card[1] + " card" : "Check the full card",
      text: "I could only read the downside: " + card[2] + ".",
    };
  const first = /^(.+?[.!?])\s+(.+)$/s.exec(text);
  return first
    ? { title: first[1].replace(/\.$/, ""), text: first[2] }
    : { title: text.replace(/\.$/, "") };
}
export const plainReason = (text: string) =>
  /Only a penalty is confirmed/.test(text)
    ? [plainNote(text)].map((n) => n.title + ". " + n.text).join("")
    : text;

export type Bought = { id: string; name: string; cost?: number; life?: number };
export type Planned = {
  id: string;
  name: string;
  cost?: number;
  life?: number;
};
type Input = {
  /** Everything on sale here. Undefined once the shop is left. */
  board?: string[];
  /** Buys of the plan on screen, if one is up right now. */
  plan?: Planned[];
  /** Cards Aegis saw leave the shop because they were bought, plus the build. */
  gone: string[];
  lives?: number;
  gold?: number;
};
const heart = (id: string) => id.endsWith("dark_carnival_life_pickup");
/** Which planned buys were made in this shop, from what Dota reports. */
export class PlanProgress {
  bought: Bought[] = [];
  /** Counts shops and rerolls, so the screen can tell a new one. */
  visit = 0;
  private board?: string[];
  private seen = new Map<string, Planned>();
  private gone = new Set<string>();
  private lives?: number;
  /** The most gold seen in this shop. */
  private purse = 0;
  step({ board, plan, gone, lives, gold = 0 }: Input) {
    const now = new Set(gone);
    if (!board) this.clear();
    else {
      const cards = board.filter((id) => !heart(id));
      const old = this.board?.filter((id) => !heart(id));
      // A purchase takes away a card or two. A reroll replaces most of them.
      const kept = old?.filter((id) => cards.includes(id)).length ?? 0;
      if (!old) this.visit++;
      else if (
        old.length &&
        cards.length &&
        kept < Math.min(old.length, cards.length) / 2
      ) {
        this.clear();
        this.visit++;
      }
      this.board = board;
      for (const [id, s] of this.seen)
        if (!s.life && now.has(id) && !this.gone.has(id)) this.add(s);
      const life = [...this.seen.values()].find((s) => s.life);
      const more = (lives ?? 0) - (this.lives ?? lives ?? 0);
      // A corrected life count costs nothing. A bought one does.
      const price = life?.cost ? life.cost / (life.life ?? 1) : 0;
      if (life && more > 0 && this.purse - gold >= price * more) {
        const n = more + (this.bought.find((b) => b.life)?.life ?? 0);
        this.bought = this.bought.filter((b) => !b.life);
        this.bought.push({
          id: life.id,
          name: n > 1 ? n + " extra lives" : "Extra life",
          ...(price ? { cost: Math.round(price) * n } : {}),
          life: n,
        });
      }
      // An undone purchase is on the plan again.
      this.bought = this.bought.filter(
        (b) => b.life || now.has(b.id) || !plan?.some((s) => s.id === b.id),
      );
      if (plan) this.seen = new Map(plan.map((s) => [s.id, s]));
    }
    this.purse = board ? Math.max(this.purse, gold) : 0;
    this.gone = now;
    this.lives = lives;
    return this.bought;
  }
  private add(s: Planned) {
    if (!this.bought.some((b) => b.id === s.id)) this.bought.push(s);
  }
  private clear() {
    this.bought = [];
    this.seen.clear();
    this.purse = 0;
    this.board = undefined;
  }
}
