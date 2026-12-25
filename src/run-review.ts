// What Aegis advised in each shop next to what was bought, and the few calls
// of a finished run worth another look. Recording and judging share this file
// so both agree on what counts as following the plan.
import type { Ranked, plan } from "./shop";
import type { ShopPlan } from "./shop-plan";
import type { HudRead } from "./hud";
import { lifeKey, usedParts } from "./shop.ts";

type Card = { id: string; name: string; price?: number; parent?: string };
type Wish = {
  id: string;
  name: string;
  cost: number;
  score: number;
  effect?: string;
  why?: string;
};
export type Advice = {
  buys: Wish[];
  reroll?: { cost: number };
  /** What the plan was saving for. */
  goal?: { id: string; name: string; cost: number };
};
type Buy = {
  at: number;
  cost: number;
  id?: string;
  name?: string;
  effect?: string;
  score?: number;
  /** Why the planner ranked it low. */
  why?: string;
  /** The planned item this purchase was for. */
  for?: string;
  /** From the plan or not. The rest can't be judged: bought before anyone
   * could read a plan, a card Aegis never read, or gold with no known use. */
  as: "plan" | "own" | "early" | "unseen" | "unknown";
};
/** One set of offers. A reroll opens the next one of the same visit. */
export type Board = {
  at: number;
  stage?: string;
  rerolled?: boolean;
  gold: number;
  left: number;
  lives?: number;
  /** The advice on screen before the first purchase that wasn't in it. */
  before?: Advice;
  /** The last advice shown for these offers. */
  last?: Advice;
  buys: Buy[];
};
export type RunShops = {
  session: number;
  match?: string;
  hero: string;
  at: number;
  boards: Board[];
};

/** Everything the recorder looks at, taken on every change during a shop. */
export type Moment = {
  at: number;
  stage?: string;
  gold: number;
  lives?: number;
  gear: string[];
  souvenirs: string[];
  reroll?: number;
  shop?: {
    /** Set when some cards couldn't be read. */
    unsure: boolean;
    cards: Card[];
    offers: Wish[];
    advice: Advice;
  };
};

const heart = (id: string) => id.endsWith("/" + lifeKey);
const part = (id: string) => {
  const [, kind, key] = id.split("/");
  return { kind, key };
};
const id = (r: Ranked) =>
  [r.entry.collection, r.entry.kind, r.entry.key].join("/");

/** The part of a shop plan that a purchase can be compared with. */
export function adviceOf(
  result: ReturnType<typeof plan>,
  shown: ShopPlan,
): Pick<NonNullable<Moment["shop"]>, "advice" | "offers"> {
  const wish = (r: Ranked): Wish => ({
    id: id(r),
    name: r.entry.name,
    cost: r.cost! * (r.quantity ?? 1),
    score: Math.round(r.score),
    ...(r.effect ? { effect: r.effect } : {}),
  });
  const buys = result.picks.map((r) => {
    const note = shown.steps.find((s) => s.entry === r.entry)?.note;
    return { ...wish(r), ...(note ? { why: note } : {}) };
  });
  const pin = result.route?.pin;
  const target = result.target;
  const goal = pin
    ? { id: pin.id, name: pin.name, cost: pin.cost }
    : target?.cost
      ? { id: id(target), name: target.entry.name, cost: target.cost }
      : undefined;
  return {
    offers: result.ranked
      .filter((r) => r.cost != null)
      .map((r) => ({
        ...wish(r),
        ...(r.score < 40 && r.reasons[0] ? { why: r.reasons[0] } : {}),
      })),
    advice: {
      buys,
      ...(shown.reroll?.use ? { reroll: { cost: shown.reroll.cost } } : {}),
      ...(goal && !buys.some((b) => b.id === goal.id) ? { goal } : {}),
    },
  };
}

/** Augments bought so far, oldest first, as "Ability · effect". */
export function boughtAugments(boards: Board[]) {
  return boards.flatMap((b) =>
    b.buys.flatMap((x) =>
      !x.effect || !x.id
        ? []
        : part(x.id).kind === "ability"
          ? [x.name + " · " + x.effect]
          : x.effect.includes(" · ")
            ? [x.effect]
            : [],
    ),
  );
}

const visitGap = 60_000;
// Nobody reads a plan, moves the cursor and buys in less time than this.
const readTime = 2500;

export class ShopLog {
  readonly boards: Board[];
  private prev?: Moment;
  private seen = -Infinity;
  private cards: Card[] = [];
  private offers: Wish[] = [];
  private advice?: Advice;
  private since = 0;
  /** Things the plans asked to save for. Buying one later follows the plan. */
  private goals = new Set<string>();
  /** The cards of this visit and of the one before, to spot pinned ones. */
  private visit = new Set<string>();
  private earlier = new Set<string>();
  constructor(boards: Board[] = []) {
    this.boards = boards;
  }

  /** Returns true when there is something new to save. */
  step(m: Moment): boolean {
    const before = JSON.stringify(this.boards.slice(-2));
    const count = this.boards.length;
    const prev = this.prev;
    if (prev?.shop) this.seen = m.at;
    const visiting = m.at - this.seen < visitGap;
    const spent = prev && visiting ? prev.gold - m.gold : 0;
    if (spent > 0) this.spend(prev!, m, spent);
    else if (prev && visiting) this.name(prev, m);
    if (m.shop) this.show(m, m.shop, visiting);
    const board = this.boards.at(-1);
    if (board && (m.shop || spent > 0)) board.left = m.gold;
    this.prev = m;
    return (
      count !== this.boards.length ||
      before !== JSON.stringify(this.boards.slice(-2))
    );
  }

  /**
   * Cards that came back unchanged from the shop before, so they were pinned:
   * the next shop replaces every other card. A reroll doesn't tell, because it
   * can leave some cards in place.
   */
  get kept() {
    return this.offers
      .filter((o) => !heart(o.id) && this.earlier.has(this.sign(o)))
      .map((o) => o.id);
  }

  private sign(o: Wish) {
    const parent = this.cards.find((c) => c.id === o.id)?.parent;
    return [o.id, o.cost, o.effect, parent].join("|");
  }

  private show(
    m: Moment,
    shop: NonNullable<Moment["shop"]>,
    visiting: boolean,
  ) {
    let board = this.boards.at(-1);
    const fresh = !board || !visiting || !this.cards.length;
    const rerolled =
      !fresh &&
      !shop.unsure &&
      this.cards.length > 3 &&
      replaced(this.cards, shop.cards);
    if (!visiting) {
      this.earlier = this.visit;
      this.visit = new Set();
      this.offers = [];
    }
    if (fresh || rerolled) {
      board = {
        at: m.at,
        ...(m.stage ? { stage: m.stage } : {}),
        ...(rerolled ? { rerolled } : {}),
        gold: m.gold,
        left: m.gold,
        ...(m.lives !== undefined ? { lives: m.lives } : {}),
        buys: [],
      };
      this.boards.push(board);
      this.advice = undefined;
      this.cards = [];
    }
    // A tooltip hides cards, it doesn't remove them.
    if (!shop.unsure || !this.cards.length) this.cards = shop.cards;
    if (shop.unsure) return;
    this.offers = shop.offers;
    for (const o of shop.offers) this.visit.add(this.sign(o));
    if (!this.advice) this.since = m.at;
    this.advice = shop.advice;
    board!.last = shop.advice;
    if (shop.advice.goal) this.goals.add(shop.advice.goal.id);
  }

  private spend(prev: Moment, m: Moment, spent: number) {
    const board = this.boards.at(-1);
    if (!board) return;
    const gained = [
      ...m.gear.filter((g) => !prev.gear.includes(g)),
      ...m.souvenirs.filter((s) => !prev.souvenirs.includes(s)),
    ];
    // The reroll price is only what was spent when nothing else explains it.
    let found = gained.map((g) => this.offer(g));
    if (!found.length) {
      const fits = (cost: number) => cost === spent;
      const heartOffer = this.offers.find((o) => heart(o.id));
      const one = this.priced().filter((o) => fits(o.cost));
      if (one.length === 1) found = one;
      else if (!one.length && prev.reroll === spent) return;
      else if (!one.length) {
        const hearts = heartOffer && this.unit(heartOffer);
        const times = hearts ? spent / hearts : 0;
        const pairs = this.priced().flatMap((a, i, all) =>
          all
            .slice(i + 1)
            .flatMap((b) => (fits(a.cost + b.cost) ? [[a, b]] : [])),
        );
        if (heartOffer && (times === 2 || times === 3))
          found = [{ ...heartOffer, cost: spent }];
        else if (pairs.length === 1) found = pairs[0];
      }
    }
    if (!found.length) {
      board.buys.push({ at: m.at, cost: spent, as: "unknown" });
      return;
    }
    const known = found.reduce((n, o) => n + (o.cost || 0), 0);
    for (const o of found) {
      const cost =
        found.length === 1 ? spent : o.cost || Math.max(0, spent - known);
      // Without a life count the planner can't rate another life.
      const blind = !!o.id && heart(o.id) && m.lives === undefined;
      this.add(board, m.at, {
        ...o,
        cost,
        ...(blind ? { score: undefined } : {}),
      });
    }
  }

  /** The inventory can follow the gold by one update. */
  private name(prev: Moment, m: Moment) {
    const board = this.boards.at(-1);
    const last = board?.buys.at(-1);
    if (last?.as !== "unknown" || m.at - last.at > 3000) return;
    const gained = m.gear.filter((g) => !prev.gear.includes(g));
    if (gained.length !== 1) return;
    board!.buys.pop();
    this.add(board!, last.at, { ...this.offer(gained[0]), cost: last.cost });
  }

  private add(
    board: Board,
    at: number,
    o: Omit<Wish, "score"> & { score?: number },
  ) {
    const planned = this.follows(o);
    const as = planned
      ? "plan"
      : !this.advice || at - this.since < readTime
        ? "early"
        : o.score === undefined
          ? "unseen"
          : "own";
    if (as === "own" && !board.before) board.before = this.advice;
    board.buys.push({
      at,
      cost: o.cost,
      id: o.id,
      ...(o.name ? { name: o.name } : {}),
      ...(o.effect ? { effect: o.effect } : {}),
      ...(o.score !== undefined ? { score: o.score } : {}),
      ...(as === "own" && o.why && !o.id.includes("/upgrade/tool_")
        ? { why: o.why }
        : {}),
      ...(planned && planned !== o.id ? { for: planned } : {}),
      as,
    });
  }

  /** Buying part of a planned item, or the item a planned part makes, counts. */
  private follows(o: { id: string; name?: string }) {
    const card = this.cards.find((c) => c.id === o.id);
    const step = this.advice?.buys.find((b) => {
      const planned = this.cards.find((c) => c.id === b.id);
      return (
        b.id === o.id ||
        (!!card?.parent && card.parent === b.name) ||
        (!!planned?.parent && planned.parent === o.name) ||
        usedParts(part(o.id), [part(b.id)]).size > 0
      );
    });
    if (step) return step.id;
    // So does the thing it was saving for, or a part of that.
    return [...this.goals].find(
      (g) => g === o.id || usedParts(part(g), [part(o.id)]).size > 0,
    );
  }

  private unit(o: Wish) {
    return this.cards.find((c) => c.id === o.id)?.price ?? o.cost;
  }
  private priced() {
    return this.offers.map((o) => ({ ...o, cost: this.unit(o) }));
  }
  private offer(wanted: string): Omit<Wish, "score"> & { score?: number } {
    const o = this.offers.find((x) => x.id === wanted);
    const card = this.cards.find((c) => c.id === wanted);
    return o
      ? { ...o, cost: this.unit(o) }
      : { id: wanted, name: card?.name ?? "", cost: card?.price ?? 0 };
  }
}

/** Less than half of the cards surviving means a reroll. */
function replaced(before: Card[], now: Card[]) {
  const ids = (rows: Card[]) => rows.map((c) => c.id).filter((c) => !heart(c));
  const old = ids(before),
    next = ids(now);
  const kept = next.filter((c) => old.includes(c)).length;
  return next.length > 3 && kept * 2 < Math.max(old.length, next.length);
}

export type Call = {
  /** Which visit of the run, counted from 1. */
  shop: number;
  stage?: string;
  rerolled?: boolean;
  gold: number;
  advised: string;
  did: string;
  why?: string;
  next: string;
  weight: number;
  /** Reference IDs for the pictures. */
  icons: { advised?: string; did?: string };
};
export type Review = {
  followed: number;
  judged: number;
  /** Purchases that can't be compared fairly. */
  skipped: number;
  shops: number;
  calls: Call[];
};

const money = (n: number) => n.toLocaleString("en-US");
const listed = (names: string[]) =>
  names.length > 1
    ? names.slice(0, -1).join(", ") + " and " + names.at(-1)
    : (names[0] ?? "");
// Below this the two choices were too close to call one of them better.
const close = 12;
const most = 3;

/** The shop calls of one run that mattered most. The result plays no part. */
export function review(
  boards: Board[],
  nameOf: (id: string) => string | undefined = () => undefined,
): Review {
  const title = (o: { id?: string; name?: string }) =>
    (o.id && nameOf(o.id)) || o.name || "an unread card";
  const priced = (o: { id?: string; name?: string; cost: number }) =>
    title(o) + " (" + money(o.cost) + ")";
  const all = boards.flatMap((b) => b.buys);
  const count = (...kinds: Buy["as"][]) =>
    all.filter((b) => kinds.includes(b.as)).length;
  const calls: Call[] = [];
  const idle: { shop: number; board: Board }[] = [];
  let shop = 0;
  boards.forEach((board, i) => {
    if (!board.rerolled) shop++;
    const next = boards[i + 1];
    const rerolledAfter = !!next?.rerolled;
    const own = board.buys.filter((b) => b.as === "own");
    const got = (id: string) =>
      board.buys.some((b) => b.id === id || b.for === id);
    const missed = [
      ...(board.before?.buys ?? []),
      ...(board.last?.buys ?? []).filter((b) => b.cost <= board.left),
    ]
      .filter(
        (b, n, rows) =>
          !got(b.id) && rows.findIndex((x) => x.id === b.id) === n,
      )
      .sort((a, b) => b.score - a.score);
    const base = {
      shop,
      ...(board.stage ? { stage: board.stage } : {}),
      ...(board.rerolled ? { rerolled: true } : {}),
      gold: board.gold,
    };
    const later = (id: string) => {
      let n = 0;
      for (const b of boards.slice(i + 1)) {
        if (!b.rerolled) n++;
        if (b.buys.some((x) => x.id === id)) return n;
      }
    };
    const bought = own.length
      ? "Bought " + listed(own.slice(0, 3).map(priced))
      : "";
    // A spare life is never a poor buy. How many to hold is an open question.
    const best = own.reduce(
      (n, b) => Math.max(n, b.score ?? 0, heart(b.id!) ? 50 : 0),
      0,
    );
    // Gold is worth nothing after the last shop.
    const final = !boards.slice(i + 1).some((b) => !b.rerolled);
    const top = missed[0];
    // Keeping the gold is a choice too, worth about as much as a weak buy.
    const gap = top ? top.score - Math.max(best, own.length ? 0 : 40) : 0;
    if (top && gap >= close) {
      const short = top.cost - board.left;
      const when = later(top.id);
      const life = heart(top.id);
      calls.push({
        ...base,
        advised: "Buy " + priced(top) + (top.effect ? " · " + top.effect : ""),
        did:
          bought ||
          (rerolledAfter ? "Rerolled" : "Left") +
            " with " +
            money(board.left) +
            " gold unspent",
        ...(top.why ? { why: top.why } : {}),
        next:
          life && !board.lives
            ? "With no extra lives, buy one before anything else."
            : short > 0
              ? "Buy " +
                title(top) +
                " first. After your other buys you were " +
                money(short) +
                " gold short."
              : rerolledAfter
                ? "Buy " +
                  title(top) +
                  " before you reroll, because the offers change."
                : "You could still afford " +
                  title(top) +
                  " when you left. Check the plan once more before you go.",
        weight: gap + (life && !board.lives ? 25 : 0) - (when ? 10 : 0),
        icons: { advised: top.id, did: own[0]?.id },
      });
      return;
    }
    const goal = board.before?.goal;
    const spent = own.reduce((n, b) => n + b.cost, 0);
    if (
      goal &&
      !final &&
      !got(goal.id) &&
      best < 50 &&
      spent * 4 >= goal.cost
    ) {
      const when = later(goal.id);
      calls.push({
        ...base,
        advised: "Save for " + priced(goal),
        did: bought,
        next:
          "Keep the gold for " +
          title(goal) +
          ". " +
          (when
            ? "You got it " + when + (when > 1 ? " shops" : " shop") + " later."
            : "You never got it in this run."),
        weight: Math.min(30, (spent / goal.cost) * 40) + (when ? 0 : 8),
        icons: { advised: goal.id, did: own[0]?.id },
      });
      return;
    }
    const weak = own
      .filter((b) => !heart(b.id!) && b.cost >= 400 && (b.score ?? 0) < 35)
      .sort((a, b) => a.score! - b.score!);
    if (weak.length && !final) {
      const waste = weak.reduce((n, b) => n + b.cost, 0);
      calls.push({
        ...base,
        advised: board.before?.reroll
          ? "Keep your gold for a reroll"
          : "Keep your gold",
        did: "Bought " + listed(weak.slice(0, 3).map(priced)),
        ...(weak[0].why ? { why: weak[0].why } : {}),
        next:
          "Leave a card alone when the plan skips it. " +
          money(waste) +
          " gold carries over to the next shop.",
        weight: Math.min(30, ((40 - weak[0].score!) * waste) / 2000),
        icons: { did: weak[0].id },
      });
      return;
    }
    if (board.last?.reroll?.cost === 0 && !rerolledAfter)
      idle.push({ shop, board });
  });
  if (idle.length) {
    const richest = idle.reduce((a, b) =>
      b.board.left > a.board.left ? b : a,
    );
    calls.push({
      shop: richest.shop,
      ...(richest.board.stage ? { stage: richest.board.stage } : {}),
      gold: richest.board.gold,
      advised: "Use the free reroll",
      did:
        "Left with " +
        money(richest.board.left) +
        " gold and the free reroll unused." +
        (idle.length > 1
          ? " The same happened in " +
            (idle.length - 1) +
            " more " +
            (idle.length > 2 ? "shops." : "shop.")
          : ""),
      next: "Press the free reroll before you leave whenever the plan ends with it.",
      weight: 10 + idle.length * 5 + Math.min(10, richest.board.left / 300),
      icons: {},
    });
  }
  return {
    followed: count("plan"),
    judged: count("plan", "own"),
    skipped: count("early", "unseen", "unknown"),
    shops: shop,
    calls: calls
      .filter((c) => c.weight >= close)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, most),
  };
}
