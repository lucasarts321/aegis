import { scanCapacity } from "./special-shop.ts";
import { usedParts } from "./shop.ts";
import {
  clearPurchaseWatch,
  reconcilePurchases,
  watchOffers,
} from "./purchase-watch.ts";
import type { Draft } from "./run";
import type { DecodedSignal } from "./live";
import type { Reading } from "./vision";

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
// A disappearing item alone proves nothing when a packet omits slots. Only
// retire previously reported ingredients of an upgrade that just appeared.
function keepPartial(owned: string[], incoming: string[], prior: string[]) {
  const part = (id: string) => {
    const [, kind, key] = id.split("/");
    return { kind, key };
  };
  const was = prior.map(part);
  const consumed = new Set<string>();
  for (const id of incoming) {
    if (prior.includes(id)) continue;
    for (const key of usedParts(part(id), was)) consumed.add(key);
  }
  return owned.filter(
    (id) =>
      !prior.includes(id) ||
      incoming.includes(id) ||
      !consumed.has(part(id).key),
  );
}
export function syncBuild(
  draft: Draft,
  current: DecodedSignal,
  previous?: DecodedSignal,
): Draft {
  if (!current.active || current.hero !== draft.hero || draft.sample)
    return draft;
  const next = { ...draft };
  if (current.gold !== undefined && current.gold !== previous?.gold)
    next.gold = String(current.gold);
  if (current.gold === undefined && previous?.gold !== undefined)
    next.gold = "";
  if (current.lives !== undefined && current.lives !== previous?.lives) {
    next.lives = current.lives;
    next.livesKnown = true;
  }
  const gear =
    current.gear ?? current.partialGear ?? (current.positions ? [] : undefined);
  if (
    gear &&
    (JSON.stringify(gear) !==
      JSON.stringify(previous?.gear ?? previous?.partialGear) ||
      !!current.gear !== !!previous?.gear ||
      JSON.stringify(current.positions) !== JSON.stringify(previous?.positions))
  ) {
    // Retain omitted slots until a later packet explicitly fills or empties
    // them. A moved item or duplicate still visible elsewhere remains owned.
    const positions = { ...(current.gear ? {} : draft.positions) };
    const displaced = new Set<string>();
    for (const [slot, id] of Object.entries(current.positions ?? {})) {
      if (positions[slot] && positions[slot] !== id)
        displaced.add(positions[slot]);
      if (id) positions[slot] = id;
      else delete positions[slot];
    }
    const stillPresent = new Set(Object.values(positions));
    // Standard ability levels say nothing about which augments were bought.
    const keep = current.gear
      ? draft.gear.filter((id) => id.includes("/ability/"))
      : keepPartial(
          draft.gear.filter(
            (id) =>
              (!previous?.temporary?.includes(id) || gear.includes(id)) &&
              (!displaced.has(id) || stillPresent.has(id)),
          ),
          gear,
          previous?.gear ?? previous?.partialGear ?? [],
        );
    next.gear = union(keep, gear);
    // A completed recipe can consume the pinned component before the next
    // packet. Only clear the pin on positive evidence of either purchase.
    if (
      next.pin &&
      (gear.includes(next.pin.id) ||
        (next.pin.parentId && gear.includes(next.pin.parentId)))
    )
      delete next.pin;
    if (current.positions || draft.positions)
      next.positions = Object.fromEntries(
        Object.entries(positions).filter(([, id]) => next.gear.includes(id)),
      );
  }
  if (
    current.souvenirs &&
    JSON.stringify(current.souvenirs) !== JSON.stringify(previous?.souvenirs)
  ) {
    next.souvenirs = union(draft.souvenirs, current.souvenirs);
    if (!draft.context?.opener && next.souvenirs.length === 1)
      next.context = { ...draft.context, opener: next.souvenirs[0] };
  }
  if (JSON.stringify(next) === JSON.stringify(draft)) return draft;
  return reconcilePurchases(draft, next, current, previous);
}

// Remove only screen-sourced cards. A dormant manual basket must never
// become active automatically just because a souvenir panel closed.
export function clearAutomaticOffers(
  draft: Draft,
  shop: boolean,
  souvenir: boolean,
): Draft {
  if (!shop && !souvenir) return draft;
  return {
    ...draft,
    ...(shop ? { items: [], prices: {}, effects: {}, cards: {} } : {}),
    ...(souvenir ? { choices: [], choiceEffects: undefined } : {}),
    round: souvenir && (shop || !draft.items.length) ? "shop" : draft.round,
  };
}

export function useOffers(draft: Draft, reading: Reading, live = false): Draft {
  const ids = reading.offers.map((e) => e.id);
  if (
    !ids.length ||
    ids.length > scanCapacity(reading.offers) ||
    new Set(ids).size !== ids.length ||
    reading.round === "unknown"
  )
    return draft;
  if (reading.round === "souvenir")
    return {
      ...clearPurchaseWatch(draft),
      choices: ids,
      round: "souvenir",
      choiceEffects: Object.fromEntries(
        reading.offers
          .filter((o) => o.effect)
          .map((o) => [o.id, o.effect!.slice(0, 140)]),
      ),
    };
  const next: Draft = {
    ...draft,
    cards: Object.fromEntries(
      reading.offers
        .filter((o) => o.parent || o.pinnable === false)
        .map((o) => [
          o.id,
          {
            ...(o.parent ? { parent: o.parent } : {}),
            ...(o.pinnable === false ? { pinnable: false } : {}),
          },
        ]),
    ),
    effects: Object.fromEntries(
      reading.offers
        .filter((o) => o.effect)
        .map((o) => [o.id, o.effect!.slice(0, 140)]),
    ),
    items: ids,
    round: "shop",
    prices: Object.fromEntries(
      reading.offers.map((o) => [
        o.id,
        o.price === undefined ? "" : String(o.price),
      ]),
    ),
  };
  return live ? watchOffers(next, reading) : clearPurchaseWatch(next);
}

// Cards that can still be compared when a tooltip, cursor or fade hides part of
// a screen. The result is advice to double-check, never a confirmed board.
export function readable(r: Reading): Reading | undefined {
  if (r.round === "unknown") return;
  const offers = r.offers.filter((o) =>
    r.round === "shop"
      ? o.confidence >= 0.9 && Number.isSafeInteger(o.price)
      : o.confidence >= 0.7,
  );
  // One of three free cards says nothing about the other two. In the shop, a
  // lone life or item with a verified price can still be weighed against saving.
  if (offers.length < (r.round === "shop" ? 1 : 2)) return;
  return { ...r, offers };
}
// Names what the player should look at before trusting a partial comparison.
export function unreadNote(all: Reading, rest: Reading) {
  const list = (names: string[]) =>
    names.slice(0, 3).join(", ") +
    (names.length > 3 ? " and " + (names.length - 3) + " more" : "") +
    ".";
  const missing = all.offers
    .filter((o) => !rest.offers.some((p) => p.id === o.id))
    .map((o) => o.name);
  if (missing.length) return "Not compared: " + list(missing);
  const costs =
    all.round === "souvenir"
      ? rest.offers.filter((o) => !o.effect).map((o) => o.name)
      : [];
  if (costs.length) return "Check the cost of " + list(costs);
  return "Look for a covered card before you choose.";
}

export function signature(r: Reading) {
  return (
    r.round +
    ":" +
    (r.lives ?? "?") +
    ":" +
    (r.owned?.join(",") ?? "") +
    ":" +
    (r.first ?? "") +
    ":" +
    (r.other?.join(",") ?? "") +
    "|" +
    r.offers
      .map(
        (o) =>
          o.id +
          ":" +
          (o.price ?? "?") +
          ":" +
          (o.effect ?? "") +
          ":" +
          (o.parent ?? "") +
          ":" +
          (o.pinnable === false ? "no" : ""),
      )
      .sort()
      .join("|")
  );
}
export class Stability {
  private previous = "";
  private applied = "";
  private misses = 0;
  private doubted = false;
  private shown = new Map<string, string>();
  reset() {
    this.shown.clear();
    this.previous = "";
    this.applied = "";
    this.misses = 0;
    this.doubted = false;
  }
  interrupt() {
    this.previous = "";
  }
  skip(r: Reading) {
    this.applied = signature(r);
    this.shown.clear();
  }
  // A tooltip over a verified shop hides some cards but contradicts none.
  // Every card that is still legible must match the board, price included.
  private covered(r: Reading) {
    if (!this.applied || r.round !== "shop" || !this.shown.size) return false;
    const rest = readable(r)?.offers;
    return (
      !!rest &&
      rest.length < this.shown.size &&
      (r.lives == null || this.applied.startsWith("shop:" + r.lives + ":")) &&
      rest.every((o) => this.shown.get(o.id) === String(o.price))
    );
  }
  // The same shop after a purchase or a slightly different reading. A new
  // board, or a card whose price went up, still withdraws the advice at once.
  private sameShop(r: Reading) {
    if (!this.applied || r.round !== "shop" || !this.shown.size) return false;
    const now = new Map(
      (readable(r)?.offers ?? []).map((o) => [o.id, o.price!]),
    );
    const bought = [...this.shown.keys()].some((id) => !now.has(id));
    let kept = 0;
    for (const [id, price] of now) {
      const before = this.shown.get(id);
      if (before === undefined) continue;
      // Buying a part lowers the total of the item it belongs to.
      if (String(price) !== before && !(bought && price < Number(before)))
        return false;
      if (String(price) === before) kept++;
    }
    return kept >= 0.6 * Math.max(this.shown.size, now.size);
  }
  step(
    r: Reading,
  ):
    | "review"
    | "apply"
    | "confirming"
    | "updating"
    | "unchanged"
    | "left"
    | "waiting" {
    if (r.round === "unknown" || !r.offers.length) {
      this.previous = "";
      if (++this.misses === 2) {
        this.applied = "";
        return "left";
      }
      return "waiting";
    }
    this.misses = 0;
    const key = signature(r);
    if (this.applied === key || this.covered(r)) {
      this.previous = "";
      this.doubted = false;
      return "unchanged";
    }
    if (
      !r.reliable ||
      r.warnings.length ||
      r.offers.some(
        (o) =>
          o.confidence < 0.9 ||
          (r.round === "shop" && !Number.isSafeInteger(o.price)),
      )
    ) {
      this.previous = "";
      // One poor frame of the same shop is no reason to drop its plan.
      if (!this.doubted && this.sameShop(r)) {
        this.doubted = true;
        return "updating";
      }
      this.applied = "";
      return "review";
    }
    this.doubted = false;
    if (key === this.previous) {
      this.applied = key;
      this.shown = new Map(r.offers.map((o) => [o.id, String(o.price)]));
      return "apply";
    }
    this.previous = key;
    if (this.sameShop(r)) return "updating";
    // A new price or board invalidates the last cue during confirmation.
    this.applied = "";
    return "confirming";
  }
}
