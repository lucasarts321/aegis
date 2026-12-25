import type { Entry } from "../reference";
import type { PlanStep, ShopPlan } from "../shop-plan";
import type { ShopFacts } from "./facts";
import type { AiPlan } from "./prompt";
import { checkPlan } from "./check.ts";

/** An AI plan in the form the phone already shows. Every price and the gold
 * left come from the shop, never from the model. Nothing if it cannot work. */
export function present(
  plan: AiPlan,
  facts: ShopFacts,
  local: ShopPlan,
  entries: Entry[],
): ShopPlan | undefined {
  const check = checkPlan(plan, facts);
  if (check.breaks.length) return;
  const steps = plan.steps.map((s): PlanStep => {
    if (s.action === "reroll") {
      const cost =
        typeof facts.reroll === "object" ? facts.reroll.price : undefined;
      return {
        kind: "reroll",
        name: cost === 0 ? "Reroll for free" : "Reroll the shop",
        ...(cost ? { cost } : {}),
        note: s.why,
      };
    }
    const i = facts.offers.findIndex((o) => o.id === s.offer_id);
    const offer = facts.offers[i];
    const base = {
      entry: entries[i],
      ...(offer.rolled_effect ? { effect: offer.rolled_effect } : {}),
    };
    if (s.action === "pin")
      return { kind: "pin", name: "Pin " + offer.name, ...base, note: s.why };
    const life = offer.type === "extra life";
    return {
      kind: life ? "life" : "buy",
      name: life && s.quantity > 1 ? s.quantity + " extra lives" : offer.name,
      cost: offer.price * s.quantity,
      ...base,
      ...(s.goes_on ? { socket: s.goes_on } : {}),
      note: [
        s.why,
        s.replaces && !offer.uses_up_your?.includes(s.replaces)
          ? "Move " + s.replaces + " out."
          : "",
        s.keep_in_backpack ? "Keep it in your backpack." : "",
      ]
        .filter(Boolean)
        .join(" "),
    };
  });
  return {
    headline: plan.headline,
    steps,
    spend: facts.gold - check.gold,
    remaining: check.gold,
    ...(plan.saving ? { bank: plan.saving } : {}),
    missed: plan.overlooked.slice(0, 4),
    hunt: plan.hunt.slice(0, 4),
    build: local.build,
  };
}
