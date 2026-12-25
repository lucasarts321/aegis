// The only place that decides what a model is told about a shop. Everything here
// is a game fact Aegis held at that moment. There is no player name, account,
// match number, recording time, screenshot or later event to pass on.
import { roleFor, slots } from "../context.ts";
import { usedParts } from "../shop.ts";
import { fullRecipes } from "../recipes.ts";
import { isInventoryOnly } from "../strategy.ts";
import { isSpecialOffer } from "../special-shop.ts";
import type { Entry } from "../reference";
import type { HudRead } from "../hud";
import type { Cohort, RollStat } from "../intelligence";
import type { plan } from "../shop";

type Input = Parameters<typeof plan>[0];
type Result = ReturnType<typeof plan>;
export type Offer = {
  id: string;
  name: string;
  type: string;
  price: number;
  rolled_effect?: string;
  description?: string;
  listed_as_part_of?: string;
  built_from?: string[][];
  uses_up_your?: string[];
  builds_into?: string[];
  can_pin: boolean;
};
export type Equipped = {
  name: string;
  note?: string;
  sockets?: number | string;
  open_sockets?: number;
  augments_not_identified?: number;
  augments?: string[];
};
/** One earlier shop of the same run. */
export type Visit = {
  stage: string;
  gold: number;
  gained: string[];
  livesAfter: number | null;
};
export type ShopFacts = ReturnType<typeof shopFacts>;

const lifeKey = "dark_carnival_life_pickup";
const share = (hits: number, total: number) =>
  total ? Math.round((100 * hits) / total) : 0;
const rounds: Record<string, string> = {
  wave: "a regular wave",
  boss: "a boss",
  approach: "a regular wave, with the final boss close",
  final: "the final boss. This is the last shop",
};
const tiers: Record<string, string> = {
  green: "common",
  blue: "uncommon",
  purple: "rare",
  yellow: "legendary",
  red: "eldritch",
};

function kindOf(entry: Entry): string {
  if (entry.key === lifeKey) return "extra life";
  if (entry.kind === "ability") return "augment for a hero ability";
  if (entry.kind === "upgrade")
    return isSpecialOffer(entry) ? "augment tool" : "augment";
  return entry.kind;
}

/** Everyday wording for one augment's record in public games. */
function record(roll: RollStat, group: Cohort) {
  return {
    augment: roll.label,
    in_wins: share(roll.wins, group.wins) + "%",
    in_round_15_losses: share(roll.late, group.late) + "%",
    ...(roll.lift !== undefined
      ? {
          leaning:
            roll.lift >= 0.05
              ? "wins"
              : roll.lift <= -0.05
                ? "losses"
                : "no clear difference",
        }
      : {}),
    ...(roll.hosts[0] ? { winners_put_it_on: roll.hosts[0][0] } : {}),
  };
}

export function shopFacts({
  input,
  result,
  hud,
  opener,
  stage,
  history,
  unread,
}: {
  input: Input;
  result: Result;
  hud?: HudRead;
  opener?: Entry;
  stage?: string;
  history: Visit[];
  /** Set when some cards could not be read. */
  unread?: string;
}) {
  const { owned, positions, context, gold } = input;
  const { active, backpack } = slots(owned, positions);
  // Midway names win, and the player's own items win over both.
  const catalog = [...(input.catalog ?? [])].filter((e) => e.kind === "item");
  const midway = catalog.filter((e) => e.collection === "midway");
  const names = new Map(
    [...catalog, ...midway, ...owned.filter((e) => e.kind === "item")].map(
      (e) => [e.key, e.name],
    ),
  );
  const rows = new Map((input.inventory ?? []).map((r) => [r.name, r]));
  const equipped = active.map((e): Equipped => {
    const r = rows.get(e.name);
    return {
      name: e.name,
      ...(isInventoryOnly(e) ? { note: "temporary, holds no augments" } : {}),
      ...(r
        ? {
            sockets: r.colors.length,
            open_sockets: r.empty,
            ...(r.occupied > r.bindings.length
              ? { augments_not_identified: r.occupied - r.bindings.length }
              : {}),
            augments: [
              ...r.bindings.map(
                (b) =>
                  b.effect +
                  " (" +
                  (tiers[r.colors[b.index] ?? ""] ?? "unknown rarity") +
                  ", socket " +
                  (b.index + 1) +
                  (b.curse === "none" ? "" : ", has a penalty") +
                  ")",
              ),
              ...(r.memory?.unassigned ?? []).map(
                (b) => b.effect + " (socket not confirmed)",
              ),
            ],
          }
        : { sockets: "not read" }),
    };
  });
  const offers = input.offers.map((o, i): Offer => {
    const used = o.entry.kind === "item" ? [...usedParts(o.entry, owned)] : [];
    const recipe = (fullRecipes[o.entry.key] ?? []).map((parts) =>
      parts.map((p) => names.get(p) ?? p),
    );
    const goals = active
      .concat(backpack)
      .map((e) => e.key)
      .concat(input.offers.map((x) => x.entry.key));
    const into = Object.entries(fullRecipes)
      .filter(
        ([key, routes]) =>
          routes.some((r) => r.includes(o.entry.key)) &&
          names.has(key) &&
          (goals.includes(key) ||
            result.route?.goals.some((g) => g.name === names.get(key))),
      )
      .map(([key]) => names.get(key)!);
    return {
      id: "o" + (i + 1),
      name: o.entry.name,
      type: kindOf(o.entry),
      price: o.cost!,
      ...(o.effect ? { rolled_effect: o.effect } : {}),
      ...(o.entry.description ? { description: o.entry.description } : {}),
      ...(o.parent ? { listed_as_part_of: o.parent } : {}),
      ...(o.entry.kind === "item" && o.entry.key !== lifeKey
        ? {
            ...(recipe.length ? { built_from: recipe } : {}),
            ...(used.length
              ? { uses_up_your: used.map((k) => names.get(k) ?? k) }
              : {}),
            ...(into.length ? { builds_into: into } : {}),
          }
        : {}),
      can_pin: o.pinnable !== false && o.entry.key !== lifeKey,
    };
  });
  const group =
    opener &&
    input.book?.cohorts.find(
      (c) => c.hero === input.hero && c.opener === opener.name,
    );
  const offered = new Set((result.intel?.offers ?? []).map((o) => o.key));
  const evidence = group && {
    about:
      "Public runs with this hero and first souvenir. Shares count finished builds, so they show what winners had, not why they won.",
    wins: group.wins,
    losses: group.losses,
    offered_now: group.rolls
      .filter((r) => offered.has(r.key))
      .map((r) => record(r, group)),
    best_augments_to_look_for: (result.intel?.chase ?? [])
      .slice(0, 6)
      .map((r) => record(r, group)),
    ...(result.evidence
      ? {
          winning_items: result.evidence.patterns,
          winning_builds_compared: result.evidence.count,
        }
      : {}),
  };
  return {
    hero: input.hero,
    usual_role: roleFor(input.hero),
    first_souvenir: opener
      ? { name: opener.name, description: opener.description }
      : "not known",
    other_souvenirs: owned
      .filter((e) => e.kind === "souvenir" && e !== opener)
      .map((e) => ({ name: e.name, description: e.description })),
    just_finished: stage ?? "not known",
    next_fight: rounds[context?.stage ?? ""] ?? "not known",
    team: context?.team?.length ? context.team : "not known",
    team_need:
      context?.need && context.need !== "auto" ? context.need : "not known",
    gold,
    extra_lives: input.livesKnown ? input.lives : "not known",
    extra_lives_maximum: 3,
    attack_speed: hud?.attackSpeed ?? "not read",
    magic_resistance: hud?.magicResistance
      ? hud.magicResistance + "%"
      : "not read",
    equipped,
    free_item_slots: Math.max(0, 6 - active.length),
    backpack: backpack.map((e) => e.name),
    free_backpack_slots: Math.max(0, 3 - backpack.length),
    unused_beside_inventory: hud?.loose ?? "not read",
    reroll: hud?.reroll
      ? {
          price: hud.reroll.cost,
          ...(hud.reroll.free ? { free_rerolls: hud.reroll.free } : {}),
        }
      : "price not read",
    offers,
    ...(unread ? { warning: "Some cards were covered. " + unread } : {}),
    run_so_far: history.map((h, i) => ({
      shop: i + 1,
      after: h.stage,
      gold_on_arrival: h.gold,
      gained_before_next_shop: h.gained,
      extra_lives_after: h.livesAfter ?? "not known",
    })),
    public_games: evidence || "No comparison available.",
  };
}
