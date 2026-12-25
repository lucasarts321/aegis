import costs from "./part-costs.json" with { type: "json" };

// The shop adds this to a part's own price for the augment on it.
export const premiums = [0, 250, 500, 800, 1200];
// Limited offers and one card per shop are 20% off, and account upgrades add
// 1, 1 and 3 points. The screen does not show which ones the player has.
const cuts = [0.8, 0.79, 0.78, 0.77, 0.76, 0.75];
/**
 * How rare the augment on a part is, from its price: 0 for no augment.
 * Undefined when the price fits none, or fits different ones at different
 * discounts.
 */
export function priceRarity(
  key: string,
  price: number,
  { markup = 1, discounts = true, slack = 1.5 } = {},
) {
  const base = (costs as Record<string, number>)[key];
  if (!base) return;
  const at = (cut: number) =>
    premiums.findIndex(
      (extra) => Math.abs(price - (base + extra) * cut * markup) <= slack,
    );
  const full = at(1);
  if (full >= 0) return full;
  if (!discounts) return;
  const found = new Set(cuts.map(at).filter((i) => i >= 0));
  return found.size === 1 ? [...found][0] : undefined;
}
