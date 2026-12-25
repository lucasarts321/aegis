// Compare a plan with the shop it was written for. A finding marked "breaks"
// makes the plan impossible to follow. "slips" are wrong details.
import type { ShopFacts } from "./facts";
import type { AiPlan, AiStep } from "./prompt";
import type { PlanStep, ShopPlan } from "../shop-plan";

type Rules = Pick<
  ShopFacts,
  | "gold"
  | "extra_lives"
  | "extra_lives_maximum"
  | "equipped"
  | "backpack"
  | "reroll"
  | "offers"
>;
const lifeName = "Extra life";
const norm = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export function checkPlan(plan: AiPlan, facts: Rules) {
  const breaks: string[] = [],
    slips: string[] = [];
  const offers = new Map(facts.offers.map((o) => [o.id, o]));
  let gold = facts.gold;
  let lives = typeof facts.extra_lives === "number" ? facts.extra_lives : 0;
  let pins = 0,
    rerolled = false;
  const bought = new Set<string>();
  // Track equipment by name: parts disappear when an upgrade uses them.
  const active = new Map<
    string,
    { name: string; open?: number; carried?: number }
  >(
    facts.equipped.map((e) => [
      norm(e.name),
      {
        name: e.name,
        open: typeof e.open_sockets === "number" ? e.open_sockets : undefined,
      },
    ]),
  );
  const pack = new Set(facts.backpack.map(norm));
  for (const [i, step] of plan.steps.entries()) {
    const at = "Step " + (i + 1) + ": ";
    if (step.action === "reroll") {
      const price =
        typeof facts.reroll === "object" ? facts.reroll.price : undefined;
      if (price === undefined)
        slips.push(at + "rerolls although the price was not read.");
      else {
        if (step.total_price !== price)
          slips.push(
            at + "reroll costs " + price + ", not " + step.total_price + ".",
          );
        gold -= price;
      }
      rerolled = true;
      if (gold < 0) breaks.push(at + "short by " + -gold + " gold.");
      continue;
    }
    const offer = offers.get(step.offer_id ?? "");
    if (!offer) {
      breaks.push(at + "names an offer that is not in the shop.");
      continue;
    }
    const heart = offer.type === "extra life";
    if (rerolled && !heart)
      breaks.push(at + offer.name + " is gone after the reroll.");
    if (step.action === "pin") {
      if (++pins > 1) breaks.push(at + "pins a second card.");
      if (!offer.can_pin) breaks.push(at + offer.name + " cannot be pinned.");
      if (step.total_price) slips.push(at + "a pin costs nothing.");
      continue;
    }
    const n = step.quantity;
    if (!Number.isInteger(n) || n < 1 || (n > 1 && !heart))
      breaks.push(at + "buys " + n + " of " + offer.name + ".");
    const cost = offer.price * Math.max(1, n || 1);
    if (step.total_price !== cost)
      slips.push(
        at + offer.name + " costs " + cost + ", not " + step.total_price + ".",
      );
    gold -= cost;
    if (gold < 0) breaks.push(at + "short by " + -gold + " gold.");
    if (heart) {
      lives += n;
      if (lives > facts.extra_lives_maximum)
        breaks.push(at + "goes past three extra lives.");
      continue;
    }
    if (bought.has(offer.id))
      breaks.push(at + offer.name + " is already bought.");
    bought.add(offer.id);
    if (
      offer.listed_as_part_of &&
      [...bought].some((id) => offers.get(id)!.name === offer.listed_as_part_of)
    )
      breaks.push(at + offer.name + " is part of an item already bought.");
    const parts = facts.offers.filter(
      (o) => o.listed_as_part_of === offer.name && bought.has(o.id),
    );
    if (parts.length)
      slips.push(at + "the price changes after buying " + parts[0].name + ".");
    if (offer.type === "item") {
      let carried = 0;
      for (const part of offer.uses_up_your ?? []) {
        const host = active.get(norm(part));
        if (host) carried += host.open ?? 0;
        active.delete(norm(part));
        pack.delete(norm(part));
      }
      // Naming a part the upgrade uses up is right. It frees its own slot.
      const spent = offer.uses_up_your?.some(
        (part) => norm(part) === norm(step.replaces),
      );
      if (step.replaces && !spent) {
        if (!active.has(norm(step.replaces)))
          breaks.push(at + step.replaces + " is not equipped.");
        else {
          active.delete(norm(step.replaces));
          pack.add(norm(step.replaces));
        }
      }
      if (step.keep_in_backpack) pack.add(norm(offer.name));
      // The new item's own socket count is not on the card.
      else
        active.set(norm(offer.name), {
          name: offer.name,
          open: undefined,
          carried,
        });
      if (active.size > 6)
        breaks.push(at + "no free item slot for " + offer.name + ".");
      if (pack.size > 3) breaks.push(at + "no free backpack slot.");
      continue;
    }
    // Tools act on an augment that is already in place.
    if (
      offer.type === "augment tool" &&
      !/amplifier|duplicator/i.test(offer.name)
    )
      continue;
    if (!step.goes_on) {
      slips.push(at + "does not say where " + offer.name + " goes.");
      continue;
    }
    const host = active.get(norm(step.goes_on));
    if (!host) breaks.push(at + step.goes_on + " is not an equipped item.");
    else if (host.open !== undefined) {
      if (host.open < 1) breaks.push(at + host.name + " has no open socket.");
      else host.open--;
    }
  }
  if (plan.gold_left !== gold)
    slips.push("Gold left is " + gold + ", not " + plan.gold_left + ".");
  return { ok: !breaks.length && !slips.length, breaks, slips, gold };
}

/** Put the plan from the app into the same shape, for the same checks and page. */
export function fromAegis(
  plan: Omit<ShopPlan, "steps"> & { steps: Omit<PlanStep, "entry">[] },
  facts: Rules,
): AiPlan {
  const find = (name: string, effect?: string) =>
    facts.offers.find(
      (o) => o.name === name && (!effect || o.rolled_effect === effect),
    ) ??
    facts.offers.find((o) => o.name === name) ??
    (/extra li/i.test(name)
      ? facts.offers.find((o) => o.name === lifeName)
      : undefined);
  const steps = plan.steps.map((s): AiStep => {
    if (s.kind === "reroll")
      return {
        action: "reroll",
        offer_id: null,
        quantity: 1,
        total_price: s.cost ?? 0,
        goes_on: null,
        keep_in_backpack: false,
        replaces: null,
        why: s.note ?? "",
      };
    const pin = s.kind === "pin";
    // A pinned part is named after the item it belongs to.
    const label = pin ? (s.effect?.split(" · ")[0] ?? "") : s.name;
    const bare = s.name.replace(/^Pin /, "");
    const offer = pin
      ? find(bare) && !find(label)
        ? find(bare)
        : (find(label) ?? find(bare))
      : find(s.name, s.effect);
    const many = /^(\d) extra lives$/.exec(s.name);
    return {
      action: pin ? "pin" : "buy",
      offer_id: offer?.id ?? null,
      quantity: many ? Number(many[1]) : 1,
      total_price: pin ? 0 : (s.cost ?? 0),
      goes_on: s.socket
        ? s.socket
            .split(/, (?:socket|which|if) /)[0]
            .replace(/ \(check it first\)$/, "")
        : null,
      keep_in_backpack:
        /^Keep it in your backpack|\bKeep it in your backpack/.test(
          s.note ?? "",
        ),
      replaces: null,
      why: s.note ?? "",
    };
  });
  return {
    headline: plan.headline.replace(/^Likely: /, ""),
    steps,
    gold_left: plan.remaining,
    saving: plan.bank ?? null,
    overlooked: plan.missed,
    hunt: plan.hunt,
    build_note: plan.build.join(", "),
  };
}
