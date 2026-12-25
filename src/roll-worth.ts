import type { Offer, Situation } from "./shop";
import { readRoll } from "./route.ts";
import { abilityLean, rollFit } from "./build-path.ts";
import { premiums, priceRarity } from "./part-price.ts";

/** 1 common to 4 legendary. */
export type Rarity = 1 | 2 | 3 | 4;
export const rarityNames = ["", "Common", "Uncommon", "Rare", "Legendary"];
export { premiums };
// What the same augment costs as a card of its own.
const loose = [0, 495, 990, 1584];
/**
 * How rare the augment on a part is, from its price: 0 for no augment. It also
 * shows an augment whose text was not read. Undefined when the price fits none.
 */
export function partRarity(key: string, price?: number | null, markup = 1) {
  if (price == null) return;
  return priceRarity(key, price, { markup }) as 0 | Rarity | undefined;
}
/**
 * What "Shop item cost +2%" penalties add to every price in this shop. Only
 * believed when it explains two parts more than plain prices do.
 */
export function shopMarkup(offers: Offer[]) {
  const parts = offers.filter((o) => o.entry.kind === "item");
  const fits = (m: number) =>
    // Full prices only: a discount can fit a wrong markup by chance.
    parts.filter(
      (o) =>
        o.cost != null &&
        priceRarity(o.entry.key, o.cost, { markup: m, discounts: false }) !==
          undefined,
    ).length;
  let best = 1,
    most = fits(1) + 1;
  for (let i = 1; i <= 15; i++) {
    const n = fits(1 + i / 100);
    if (n > most) [best, most] = [1 + i / 100, n];
  }
  return best;
}
export function rarityOf(o: Offer, markup = 1): 0 | Rarity | undefined {
  if (o.entry.kind === "item") return partRarity(o.entry.key, o.cost, markup);
  if (o.cost == null) return;
  const i = loose.findIndex((n) => o.cost! <= n * markup * 1.05);
  return (i < 0 ? 4 : i) as 0 | Rarity;
}

// Winners take a common augment for their main ability about as readily as a
// good item, and a legendary one half the time it is offered.
const points = [0, 10, 14, 20, 26];
export type RollWorth = {
  points: number;
  subject: string;
  rarity: number;
  /** The first souvenir's own augment. */
  opener: boolean;
};
/** What the augment on a part adds to it for this run. */
export function rollWorth(
  hero: string,
  s: Pick<Situation, "build" | "opener">,
  o: Offer & { intel?: { key: string } },
  markup = 1,
): RollWorth | undefined {
  if (o.entry.kind !== "item" || !o.effect?.includes(" · ")) return;
  const subject = o.effect.split(" · ")[0];
  const { upside, downside } = readRoll(o.effect);
  // A bonus without its number still says what it feeds. A penalty alone doesn't.
  if (!upside && (downside || !/[a-z]/i.test(o.effect.split(" · ")[1]))) return;
  const rarity = rarityOf(o, markup) || 1;
  const opener = subject === s.opener?.name;
  const share = opener ? 1 : s.build ? abilityLean(hero, s.build, subject) : 0;
  const fit = s.build && o.intel && rollFit(hero, s.build, o.intel.key);
  const worth =
    points[rarity] *
      share *
      (upside ? 1 : 0.8) *
      (fit !== undefined && fit < 0 ? 0.6 : 1) -
    downside * 4;
  return {
    points: Math.round(Math.max(share < 0.2 ? -4 : 0, worth)),
    subject,
    rarity,
    opener,
  };
}
