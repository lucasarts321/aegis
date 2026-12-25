import type { ShopFacts } from "./facts";
import type { AiPlan } from "./prompt";
import { checkPlan } from "./check.ts";

// Decides when two looks at a shop are the same shop, so one saved plan can
// serve both. Everything here errs towards not asking again.

/** Read from the screen, so any of these can drop out for a moment. */
type Soft = {
  gold: number;
  lives?: number;
  fight?: string;
  reroll?: number;
  /** Sockets and open sockets by item. */
  sockets: Record<string, [number, number]>;
};
export type ShopKey = {
  /** Hero, build and cards on sale. Any difference is another shop. */
  core: string;
  soft: Soft;
  /** What each offer id stood for. Cards can be read in another order. */
  ids: string[];
};
export type SavedPlan = Pick<ShopKey, "soft" | "ids"> & { plan: AiPlan };

const known = <T>(v: T | string): T | undefined =>
  typeof v === "string" ? undefined : v;
const card = (o: ShopFacts["offers"][number]) =>
  [o.name, o.rolled_effect ?? "", o.listed_as_part_of ?? ""]
    .map((t) => t.toLowerCase().replace(/[^a-z0-9+-]/g, ""))
    .concat(String(o.price))
    .join("|");

export function shopKey(facts: ShopFacts): ShopKey {
  const ids = facts.offers.map(card);
  const opener = facts.first_souvenir;
  return {
    core: JSON.stringify([
      facts.hero,
      typeof opener === "string" ? null : opener.name,
      facts.other_souvenirs.map((s) => s.name).sort(),
      facts.team,
      facts.team_need,
      facts.equipped.map((e) => e.name).sort(),
      [...facts.backpack].sort(),
      [...ids].sort(),
    ]),
    soft: {
      gold: facts.gold,
      lives: known<number>(facts.extra_lives),
      fight: facts.next_fight === "not known" ? undefined : facts.next_fight,
      reroll: known<{ price: number }>(facts.reroll)?.price,
      sockets: Object.fromEntries(
        facts.equipped
          .filter(
            (e) =>
              typeof e.sockets === "number" && e.open_sockets !== undefined,
          )
          .map((e): [string, [number, number]] => [
            e.name,
            [e.sockets as number, e.open_sockets!],
          ])
          .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
      ),
    },
    ids,
  };
}

/** Nothing about this shop is still waiting to be read. */
export const complete = ({ soft }: ShopKey, facts: ShopFacts) =>
  soft.lives !== undefined &&
  soft.fight !== undefined &&
  soft.reroll !== undefined &&
  facts.equipped.every((e) => e.note || soft.sockets[e.name]);

/** The same plan with its offer ids pointing at the cards as read now. */
function relabel(saved: SavedPlan, key: ShopKey): AiPlan | undefined {
  const free = new Map<string, string[]>();
  key.ids.forEach((id, i) =>
    free.set(id, [...(free.get(id) ?? []), "o" + (i + 1)]),
  );
  const now = new Map(
    saved.ids.map((id, i) => ["o" + (i + 1), free.get(id)?.shift()]),
  );
  const steps = saved.plan.steps.map((s) => ({
    ...s,
    offer_id: s.offer_id && (now.get(s.offer_id) ?? null),
  }));
  if (steps.some((s) => s.action !== "reroll" && !s.offer_id)) return;
  return { ...saved.plan, steps };
}

const differs = (a: unknown, b: unknown) =>
  a !== undefined && b !== undefined && String(a) !== String(b);

/**
 * The saved plan, if it still holds for the shop as it stands. A detail that
 * could not be read on either side is not a change. New gold is a change only
 * when it breaks the plan or reaches something the plan left behind.
 */
export function reuse(
  saved: SavedPlan,
  key: ShopKey,
  facts: ShopFacts,
): AiPlan | undefined {
  const was = saved.soft,
    now = key.soft;
  if (
    differs(was.lives, now.lives) ||
    differs(was.fight, now.fight) ||
    differs(was.reroll, now.reroll) ||
    Object.entries(now.sockets).some(([k, v]) => differs(was.sockets[k], v))
  )
    return;
  const plan = relabel(saved, key);
  if (!plan) return;
  const check = checkPlan(plan, facts);
  if (check.breaks.length) return;
  const left = check.gold,
    before = left - now.gold + was.gold;
  const used = new Set(plan.steps.map((s) => s.action + s.offer_id));
  const rest = facts.offers
    .filter((o) => !used.has("buy" + o.id))
    .map((o) => o.price);
  if (now.reroll && !plan.steps.some((s) => s.action === "reroll"))
    rest.push(now.reroll);
  if (rest.some((p) => p <= left !== p <= before)) return;
  return { ...plan, gold_left: left };
}

/** One exact shop, for the record that stops a second call. */
export const exact = (key: ShopKey) =>
  JSON.stringify([key.core, key.soft.gold, key.soft]);
