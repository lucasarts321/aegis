import { lifeKey, usedParts } from "./shop.ts";
import type { DecodedSignal } from "./live";
import type { Draft } from "./run";
import type { OfferRead, Reading } from "./vision";

type Card = Pick<OfferRead, "id" | "name" | "price" | "parent" | "pinnable">;

// Keep this separate from the visible basket. An OCR confirmation frame
// temporarily empties that basket, often at the precise moment GSI arrives.
export type PurchaseState = {
  board: Card[];
  hidden: string[];
  stale: Record<string, number>;
  hearts?: number;
};

const part = (id: string) => {
  const [, kind, key] = id.split("/");
  return { kind, key };
};
const heart = (id: string) => part(id).key === lifeKey;
const main = (o: Card) =>
  part(o.id).kind === "item" &&
  !heart(o.id) &&
  !o.parent &&
  o.pinnable !== false;

function rerolled(before: Card[], now: Card[]) {
  // One main card is replaced immediately when it is bought. A reroll
  // normally changes two or three, since a pinned column may survive.
  const old = before.filter(main),
    fresh = now.filter(main);
  if (old.length && fresh.length) {
    const overlap = fresh.filter((o) => old.some((p) => p.id === o.id)).length;
    return Math.min(old.length, fresh.length) - overlap >= 2;
  }
  return !before.some((a) => now.some((b) => a.id === b.id && !heart(a.id)));
}

export function clearPurchaseWatch(d: Draft): Draft {
  if (!d.purchase) return d;
  const next = { ...d };
  delete next.purchase;
  return next;
}

// Only suppress the stale card. Never book ownership, infer a stat roll,
// remove gold twice, or discard another item's pin based on a gold debit.
function visible(
  d: Draft,
  state: PurchaseState,
  lives = d.livesKnown ? d.lives : undefined,
): Draft {
  const ids = d.items.filter(
    (id) =>
      !state.hidden.includes(id) &&
      state.stale[id] === undefined &&
      !(
        heart(id) &&
        (state.hearts !== undefined || (lives !== undefined && lives >= 3))
      ),
  );
  if (ids.length === d.items.length) return { ...d, purchase: state };
  const keep = <T>(rows: Record<string, T>) =>
    Object.fromEntries(Object.entries(rows).filter(([id]) => ids.includes(id)));
  return {
    ...d,
    purchase: state,
    items: ids,
    prices: keep(d.prices),
    ...(d.cards ? { cards: keep(d.cards) } : {}),
    ...(d.effects ? { effects: keep(d.effects) } : {}),
  };
}

function retire(state: PurchaseState, ids: string[], invalidate: boolean) {
  const hidden = new Set(state.hidden);
  for (const id of ids) {
    const item = state.board.find((o) => o.id === id);
    // The price can refresh before the inventory packet arrives. A card
    // already withdrawn on a debit, or absent from the refreshed board,
    // must not invalidate the replacement quote a second time.
    if (!item || hidden.has(id)) continue;
    hidden.add(id);
    if (part(id).kind !== "item") continue;
    for (const o of state.board) {
      if (item.name && o.parent === item.name) hidden.add(o.id);
      // A component purchase changes the remaining quote for the upgrade.
      // Wait for the actual new total rather than guessing the price.
      if (
        invalidate &&
        o.price &&
        main(o) &&
        ((item.parent && o.name === item.parent) ||
          usedParts(part(o.id), [part(id)]).has(part(id).key))
      )
        state.stale[o.id] = o.price;
    }
  }
  state.hidden = [...hidden];
}

export function watchOffers(d: Draft, r: Reading): Draft {
  const board = r.offers.map(({ id, name, price, parent, pinnable }) => ({
    id,
    name,
    price,
    parent,
    pinnable,
  }));
  const prior = d.purchase;
  const same = prior && !rerolled(prior.board, board);
  const state: PurchaseState = {
    board,
    hidden: same ? prior.hidden.slice() : [],
    stale: same ? { ...prior.stale } : {},
  };
  for (const o of board)
    if (o.price && state.stale[o.id] !== o.price) delete state.stale[o.id];
  // A component can be invisible in the first post-buy scan and then
  // reappear as OCR improves. Keep the whole completed column retired.
  for (const o of board)
    if (
      o.parent &&
      !state.hidden.includes(o.id) &&
      board.some(
        (main) => main.name === o.parent && state.hidden.includes(main.id),
      )
    )
      state.hidden.push(o.id);
  const lives = r.lives ?? (d.livesKnown ? d.lives : undefined);
  if (
    same &&
    prior.hearts !== undefined &&
    (lives === undefined || lives === prior.hearts)
  )
    state.hearts = prior.hearts;
  // A visible card may already be owned on the first scan, including a
  // finished recipe whose cheaper components are still printed beneath it.
  retire(
    state,
    [
      ...d.gear.filter((id) => part(id).kind === "item"),
      ...d.souvenirs,
      ...(r.owned ?? []),
    ],
    false,
  );
  return visible(d, state, lives);
}

const tools: Record<string, string> = {
  dark_carnival_socket_tool_cleanse: "tool_cleanser",
  dark_carnival_socket_tool_duplicate: "tool_duplicator",
  dark_carnival_socket_tool_extract: "tool_extractor",
  dark_carnival_socket_tool_upgrade: "tool_upgrader",
};

export function reconcilePurchases(
  d: Draft,
  next: Draft,
  current: DecodedSignal,
  previous?: DecodedSignal,
): Draft {
  const prior = d.purchase;
  if (!prior || d.round !== "shop") return next;
  const state: PurchaseState = {
    ...prior,
    hidden: [...prior.hidden],
    stale: { ...prior.stale },
  };
  const added = [
    ...next.gear.filter((id) => !d.gear.includes(id)),
    ...next.souvenirs.filter((id) => !d.souvenirs.includes(id)),
  ];
  const purchases = added.map((id) => {
    const tool = tools[part(id).key];
    return tool ? "midway/upgrade/" + tool : id;
  });
  retire(state, purchases, true);
  // An automatic upgrade can consume a component in the same GSI tick.
  // Only retire previously held parts genuinely absent from the new build.
  const consumed = new Set(
    added.flatMap((id) => [...usedParts(part(id), d.gear.map(part))]),
  );
  retire(
    state,
    d.gear.filter(
      (id) => !next.gear.includes(id) && consumed.has(part(id).key),
    ),
    false,
  );
  const moved =
    current.lives !== undefined &&
    current.lives !== (d.livesKnown ? d.lives : undefined);
  if (moved) delete state.hearts;
  const debit =
    previous?.gold != null && current.gold != null
      ? previous.gold - current.gold
      : 0;
  if (
    debit > 0 &&
    !moved &&
    !purchases.some((id) => prior.board.some((o) => o.id === id))
  ) {
    const matches = prior.board.filter(
      (o) =>
        o.price &&
        !prior.hidden.includes(o.id) &&
        (o.price === debit ||
          (heart(o.id) && debit % o.price === 0 && debit / o.price <= 3)),
    );
    if (matches.length === 1) {
      const o = matches[0];
      if (heart(o.id)) {
        // Multiple lives can be bought in rapid succession. Wait for a
        // changed count before advising another, without inventing hearts.
        if (d.livesKnown) state.hearts = d.lives;
      } else {
        // A unique displayed quote is evidence to withdraw the cue only.
        // GSI does not identify loose augments by their actual effect.
        retire(state, [o.id], true);
      }
    }
  }
  return visible(next, state);
}
