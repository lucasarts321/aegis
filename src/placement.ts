import type { SocketItem } from "./sockets";
import type { Situation } from "./shop";
import type { Cohort } from "./intelligence";
import type { Target } from "./targets";
import { eid } from "./context.ts";
import { boots, heroTargets, traitsOf } from "./strategy.ts";

type Address = { host: string; name: string; slot: number; index: number };
export type Destination = Address & {
  colors: string[];
  redRims: number[];
  reason: string;
};
export type Reservation = Address & {
  tool: "Amplifier" | "Duplicator";
  reason: string;
};
export type Placement = {
  state: "ready" | "check" | "hold";
  source: "revealed" | "shop" | "plan";
  effect?: string;
  call: string;
  reason: string;
  choices: Destination[];
  reserve?: Reservation;
  warning?: string;
};
type Value = {
  key: string;
  score: number;
  core: boolean;
  effect: string;
  drawback?: string;
};
type Installed = Value & { row: SocketItem; full?: boolean };
type Frame = {
  s: Situation;
  hero: string;
  group?: Cohort;
  rows: SocketItem[];
  rolls: Installed[];
  complete: boolean;
};
export type PlacementCard = Value & { source: "revealed" | "shop" };
type Layout = {
  row: SocketItem;
  empty: number[];
  clean: Value[];
  amplifier: number;
  danger: boolean;
  quality: number;
  stats: number;
  why: string;
  unknown: number;
};

const address = (row: SocketItem, index: number): Address => ({
  host: row.host,
  name: row.name,
  slot: row.slot,
  index,
});
const describe = (where: Address) =>
  where.name + " · socket " + (where.index + 1);
function choice(h: Layout, reason: string): Destination {
  return {
    ...address(h.row, h.empty[0]),
    colors: h.row.colors,
    redRims: h.row.redRims,
    reason,
  };
}

// An installed booster is useful only when the identity, tier, positive
// sign and absence of an attached downside are independent confirmations.
const amplifier = (row: SocketItem) => {
  const found = row.bindings.filter((b) =>
    b.effect.startsWith("Augment Amplifier ·"),
  );
  if (found.length !== 1) return 0;
  const b = found[0],
    pct = Number(
      /^Augment Amplifier · Augment power \+(15|25|35)%$/.exec(b.effect)?.[1],
    );
  return b.curse === "none" &&
    !row.redRims.includes(b.index) &&
    row.colors[b.index] ===
      ({ 15: "blue", 25: "purple", 35: "yellow" } as Record<number, string>)[
        pct
      ]
    ? pct
    : 0;
};
function layouts({ rows, rolls, hero, s }: Frame): Layout[] {
  return rows.map((row) => {
    const equipment = s.active.find((e) => eid(e) === row.host)!;
    const clean = rolls.filter((b) => b.row === row && !b.full && !b.drawback);
    const traits = traitsOf(equipment);
    const need =
      s.task === "tank"
        ? ["armor", "health", "barrier", "heal", "strength"]
        : s.task === "wave"
          ? ["cycle", "spell", "control", "onHit"]
          : ["damage", "speed", "onHit", "agility", "spell"];
    const relevant = traits.some((t) => need.includes(t));
    const matches = s.matches?.gear.get(row.name) ?? 0;
    const stats = s.matches?.stats.get(row.name) ?? 0;
    const anchor = heroTargets(hero).includes(row.name);
    const coreItem =
      equipment.category === "Equipment" || equipment.category === "Antique";
    const kept = coreItem || anchor || matches > 0;
    const quality =
      (coreItem ? 9 : 0) +
      (matches ? 8 : anchor ? 6 : 0) +
      (relevant ? 4 : 0) +
      (boots.has(row.name) ? 4 : 0) +
      Math.min(row.colors.length, 5) * 2;
    const why = matches
      ? matches + " similar builds kept " + row.name + "."
      : anchor
        ? "Fits your hero’s long-term build."
        : kept
          ? "Favors a finished item over a component."
          : row.empty > 1
            ? "Room to add another roll later."
            : "Uses an open socket without replacing anything.";
    const amp = amplifier(row);
    return {
      row,
      clean,
      quality,
      stats,
      amplifier: amp,
      why,
      danger: row.colors.includes("red") || !!row.redRims.length,
      unknown: Math.max(0, row.occupied - clean.length - Number(!!amp)),
      empty: row.colors.flatMap((c, i) => (c === "empty" ? [i] : [])),
    };
  });
}
function hostEvidence(group: Cohort | undefined, key: string, name: string) {
  if (!group || group.wins < 10) return;
  const roll = group.rolls.find((r) => r.key === key);
  if (!roll || roll.wins < 3 || roll.wins > group.wins) return;
  const hits = roll.hosts.find(([host]) => host === name)?.[1];
  if (!hits || !Number.isSafeInteger(hits) || hits < 3 || hits > roll.wins)
    return;
  return {
    bonus: Math.min(8, Math.round((hits * 12) / roll.wins)),
    text:
      hits.toLocaleString("en-US") + " winning builds put this effect here.",
  };
}

// Evaluate the best use of a second socket *after* each possible placement.
// One reservation can survive. It is a preference, never a purchase or lock.
function future(
  layout: Layout[],
  s: Situation,
  after?: Layout,
  card?: PlacementCard,
) {
  if (s.final) return;
  let best: { value: number; reserve: Reservation } | undefined;
  for (const h of layout) {
    const placing = h === after;
    const index = h.empty[placing ? 1 : 0];
    if (index === undefined || h.danger || (placing && card?.drawback))
      continue;
    const clean = placing && card ? [...h.clean, card] : h.clean;
    const strong = clean.filter((x) => x.core || x.score >= 48);
    if (!strong.length) continue;
    const boost = clean.length >= 2 && !h.amplifier && !h.unknown;
    const copy = [...strong].sort((a, b) => b.score - a.score)[0];
    const value = boost
      ? 22 + Math.min(12, clean.length * 3)
      : copy.core
        ? 17
        : 10;
    const worth = s.near ? Math.round(value * 0.35) : value;
    if (best && best.value >= worth) continue;
    const reserve: Reservation = {
      ...address(h.row, index),
      tool: boost ? "Amplifier" : "Duplicator",
      reason: boost
        ? clean.length + " verified effects could share a boost."
        : "Leave room for another " + copy.effect.split(" · ")[0] + " roll.",
    };
    best = { value: worth, reserve };
  }
  return best;
}
function conditional(plan: Placement): Placement {
  if (plan.reserve)
    return {
      ...plan,
      reserve: {
        ...plan.reserve,
        reason:
          "If you use this placement, " +
          plan.reserve.reason[0].toLowerCase() +
          plan.reserve.reason.slice(1),
      },
    };
  return plan;
}

export function planPlacement(
  frame: Frame,
  card?: PlacementCard,
  ampTarget?: Target,
): Placement | undefined {
  const { s, group } = frame;
  const layout = layouts(frame);
  if (ampTarget) {
    const ordered = layout
      .filter((h) => h.row.occupied >= 2)
      .sort(
        (a, b) =>
          Number(b.row.host === ampTarget.host) -
            Number(a.row.host === ampTarget.host) ||
          Number(a.danger) - Number(b.danger) ||
          b.clean.length - a.clean.length,
      );
    const choices = ordered.map((h) =>
      choice(
        h,
        h.danger
          ? h.row.host === ampTarget.host
            ? ampTarget.reason
            : "Inspect the Eldritch effects first."
          : h.amplifier
            ? "Verify stacking before using another Amplifier."
            : h.clean.length + " of " + h.row.occupied + " effects verified.",
      ),
    );
    const source = ampTarget.pending ? "revealed" : "shop";
    if (
      !choices.length ||
      choices[0].host !== ampTarget.host ||
      ampTarget.state === "hold"
    )
      return {
        state: "hold",
        source,
        effect: card?.effect,
        choices: [],
        call: "Hold the Amplifier",
        reason: ampTarget.reason,
      };
    return {
      state: ampTarget.state,
      source,
      effect: card?.effect,
      choices,
      call: ampTarget.call,
      reason: ampTarget.reason,
      warning:
        ampTarget.state === "check"
          ? "Verify all effects and penalties before using the Amplifier."
          : undefined,
    };
  }
  if (!card) {
    const reserve = frame.complete ? future(layout, s)?.reserve : undefined;
    if (!reserve) return;
    return {
      state: "hold",
      source: "plan",
      call:
        "Save " +
        describe(reserve) +
        " for " +
        (reserve.tool === "Amplifier" ? "an " : "a ") +
        reserve.tool,
      reason: reserve.reason,
      reserve,
      choices: [],
    };
  }
  if (!layout.length) return;
  const stats = card.key === "item_stat_bonus";
  const ranked = layout
    .map((h) => {
      const stacked = h.clean.filter((b) => b.key === card.key).length;
      const keyRolls = h.clean.filter((b) => b.core).length;
      const paired = card.core && keyRolls > 0;
      const groupTogether = paired || stacked > 0;
      const evidence = hostEvidence(group, card.key, h.row.name);
      const next = future(layout, s, h, card);
      // Auxiliary rolls should avoid displacing a future boost. A strong
      // incoming roll can justify using the last socket of a valuable group.
      const penalty = h.danger ? 8 : 0;
      const cluster = groupTogether
        ? Math.min(32, 17 + keyRolls * 4 + stacked * 5)
        : 0;
      const value =
        h.quality +
        (evidence?.bonus ?? 0) +
        cluster +
        (next?.value ?? 0) -
        penalty +
        (stats ? Math.min(12, h.stats * 4) : 0) +
        (h.amplifier && !card.drawback ? 25 + h.amplifier / 2 : 0);
      const why =
        h.amplifier && !card.drawback
          ? "An installed +" +
            h.amplifier +
            "% Amplifier boosts other rolls here."
          : stats && h.stats
            ? h.stats + " similar builds used Item Base Stats here."
            : stacked
              ? "Groups another " +
                card.effect.split(" · ")[0] +
                " roll on this item."
              : paired
                ? "Keeps effects tied to your opening souvenir together."
                : evidence?.bonus
                  ? evidence.text
                  : h.why;
      return { h, value, why, next };
    })
    .sort(
      (a, b) =>
        b.value - a.value ||
        b.h.empty.length - a.h.empty.length ||
        a.h.row.slot - b.h.row.slot,
    );
  const best = ranked[0];
  const choices = ranked.map((x) => choice(x.h, x.why));
  const check = !!card.drawback || !frame.complete;
  const warning = card.drawback
    ? "Confirm " +
      card.drawback +
      " is worth the benefit. The penalty stays until cleansed."
    : !frame.complete
      ? "Recheck the active equipment and open slots before committing."
      : undefined;
  const reserve = frame.complete ? best.next?.reserve : undefined;
  const reason =
    best.why +
    (reserve && reserve.host !== best.h.row.host
      ? " Keeps " + describe(reserve) + " free."
      : "");
  const plan: Placement = {
    state: check ? "check" : "ready",
    source: card.source,
    effect: card.effect,
    call:
      (check
        ? "Check "
        : card.source === "shop"
          ? "After buying, use "
          : "Place on ") + describe(choices[0]),
    reason,
    warning,
    choices,
    reserve,
  };
  return check ? conditional(plan) : plan;
}
