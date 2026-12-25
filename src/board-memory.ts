import type { OfferRead, Reading } from "./vision";

const covered =
  "Check the main item names and totals hidden or unreadable on screen.";

const values = (o: OfferRead) =>
  (o.effect?.match(/[^·/]+ [+-][\d.]+%?/g) ?? []).map((v) => v.trim());
// The cursor can also hide part of a bonus that an earlier frame showed whole.
// Keep the earlier text only when it says everything the new one says.
function fuller(old: OfferRead, now: OfferRead): OfferRead {
  const before = values(old),
    after = values(now);
  return before.length > after.length &&
    after.every((v) => before.includes(v)) &&
    Math.abs(old.x - now.x) < 20 &&
    Math.abs(old.y - now.y) < 8
    ? { ...now, effect: old.effect }
    : now;
}

/**
 * A tooltip follows the cursor, so it can hide a different card in every frame
 * and leave no frame with the whole shop. This remembers the cards of the shop
 * on screen and puts a covered main card back once it was read twice.
 *
 * Nothing is carried over when the shop could have changed: after a purchase or
 * reroll (gold fell), when a remembered price differs, when another card is in
 * the same place, or when the shop was gone for a few seconds.
 */
export class BoardMemory {
  private cards = new Map<string, { offer: OfferRead; seen: number }>();
  private at = -Infinity;
  private gold?: number;
  reset() {
    this.cards.clear();
  }
  step(r: Reading, at: number, gold?: number): Reading {
    if (r.round !== "shop" || r.layout !== "panel") return r;
    const spent =
      gold !== undefined && this.gold !== undefined && gold < this.gold;
    this.gold = gold ?? this.gold;
    if (spent || at - this.at > 4000 || this.changed(r)) this.reset();
    this.at = at;
    const offers = r.offers.map((offer) => {
      const old = this.cards.get(offer.id);
      const best = old ? fuller(old.offer, offer) : offer;
      this.cards.set(offer.id, { offer: best, seen: (old?.seen ?? 0) + 1 });
      return best;
    });
    const better = offers.filter((o, i) => o !== r.offers[i]);
    if (better.length) {
      const unread = r.unread?.filter(
        (u) =>
          !better.some((o) => u.startsWith(o.name + ": couldn’t read all")),
      );
      const { unread: _, ...rest } = r;
      r = { ...rest, offers, ...(unread?.length ? { unread } : {}) };
    }
    return r.hidden?.length ? this.fill(r) : r;
  }
  private changed(r: Reading) {
    return r.offers.some((o) => {
      const old = this.cards.get(o.id);
      if (old) return old.offer.price !== o.price;
      return [...this.cards.values()].some(
        ({ offer: p }) => Math.abs(p.x - o.x) < 20 && Math.abs(p.y - o.y) < 8,
      );
    });
  }
  private fill(r: Reading): Reading {
    const known = [...this.cards.values()]
      .filter((c) => c.seen > 1)
      .map((c) => c.offer);
    const shown = new Set(r.offers.map((o) => o.id));
    // Two cards must still be legible, or this may be another shop.
    if (r.offers.filter((o) => known.some((k) => k.id === o.id)).length < 2)
      return r;
    const back: OfferRead[] = [];
    for (const { x, total } of r.hidden!) {
      const main = known.find(
        (o) =>
          !shown.has(o.id) &&
          Math.abs(o.x - x) < 20 &&
          !o.parent &&
          o.pinnable !== false &&
          (total === undefined || total === o.price),
      );
      if (!main) return r;
      back.push(
        main,
        ...known.filter((o) => o.parent === main.name && !shown.has(o.id)),
      );
    }
    const warnings = r.warnings.filter((w) => w !== covered);
    const { hidden: _, ...rest } = r;
    return {
      ...rest,
      offers: [...r.offers, ...back],
      warnings,
      reliable: !warnings.length,
    };
  }
}
