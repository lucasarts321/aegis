import {
  isSpecialOffer,
  isToolId,
  REGULAR_OFFERS,
  TOOL_OFFERS,
} from "./special-shop.ts";
import type { Entry } from "./reference";
import { lifeKey, usedParts } from "./shop.ts";
import { cleanContext, type RunContext } from "./context.ts";
import type { Pin } from "./route";
import type { PurchaseState } from "./purchase-watch";
export type Draft = {
  // Live shop only. Never restored by restoreDraft.
  purchase?: PurchaseState;
  pin?: Pin;
  cards?: Record<string, { parent?: string; pinnable?: boolean }>;
  stageHint?: { stage: "wave" | "boss" | "approach" | "final"; label: string };
  context?: RunContext;
  effects?: Record<string, string>;
  // A cost printed on a free reward belongs only to this board. A random
  // roll's eventual effect is independent of this displayed downside.
  choiceEffects?: Record<string, string>;
  augments?: string[];
  tools?: string[];
  hero: string;
  gold: string;
  lives: number;
  livesKnown?: boolean;
  gear: string[];
  positions?: Record<string, string>;
  souvenirs: string[];
  items: string[];
  choices: string[];
  prices: Record<string, string>;
  round: "shop" | "souvenir";
  sample: boolean;
};
export function fresh(hero: string): Draft {
  return {
    hero,
    gold: "",
    lives: 0,
    gear: [],
    souvenirs: [],
    items: [],
    choices: [],
    prices: {},
    round: "shop",
    sample: false,
  };
}

const examplePrices = {
  "midway/item/cloak": "927",
  "midway/item/dark_carnival_life_pickup": "680",
  "midway/item/pipe": "3868",
  "midway/item/ring_of_tarrasque": "1782",
  "midway/ability/dawnbreaker_luminosity_dc": "495",
  "midway/item/force_staff": "1782",
  "midway/item/moon_shard": "3240",
};
export function example(): Draft {
  return {
    ...fresh("Dawnbreaker"),
    gold: "2756",
    sample: true,
    items: Object.keys(examplePrices),
    prices: { ...examplePrices },
  };
}
export const numberText = (s: unknown): s is string =>
  typeof s === "string" && /^\d{0,7}$/.test(s);
export function restoreDraft(
  raw: string | null,
  hero: string,
  library: Map<string, Entry>,
): Draft {
  if (!raw) return fresh(hero);
  try {
    const r: Draft = JSON.parse(raw);
    if (
      !numberText(r.gold) ||
      !Number.isSafeInteger(r.lives) ||
      r.lives < 0 ||
      r.lives > 99 ||
      r.hero !== hero
    )
      return fresh(hero);
    const ids = (list: string[], kinds: string[]) => [
      ...new Set(
        list.filter((id) => {
          const a = library.get(id);
          return (
            a &&
            kinds.includes(a.kind) &&
            (a.kind !== "ability" || a.hero === hero)
          );
        }),
      ),
    ];
    let regular = 0,
      tools = 0;
    const items = ids(r.items, ["item", "ability", "souvenir", "upgrade"])
      .filter((id) => !id.startsWith("midway/upgrade/random_"))
      .filter((id) =>
        isToolId(id) ? ++tools <= TOOL_OFFERS : ++regular <= REGULAR_OFFERS,
      );
    const souvenirs = ids(r.souvenirs, ["souvenir"]);
    const choices = ids(r.choices, ["souvenir", "upgrade"]).filter(
      (id) =>
        !id.includes("/upgrade/") || id.startsWith("midway/upgrade/random_"),
    );
    const validText = (s: unknown): s is string =>
      typeof s === "string" && !!s.trim() && s.length <= 140;
    const p = r.pin;
    const item = p && library.get(p.id);
    const parent = p?.parentId && library.get(p.parentId);
    const validParent =
      !p?.parentId ||
      (parent &&
        parent.kind === "item" &&
        parent.key !== lifeKey &&
        parent.name === p.parent &&
        p.parentId !== p.id);
    const completed =
      p &&
      validText(p.parent) &&
      r.gear.some(
        (id) => id === p.parentId || library.get(id)?.name === p.parent,
      );
    const pin =
      p &&
      item &&
      validParent &&
      !completed &&
      ((item.kind === "item" &&
        item.key !== lifeKey &&
        !r.gear.includes(p.id)) ||
        (item.kind === "ability" && item.hero === hero) ||
        (item.kind === "upgrade" && item.key.startsWith("relic_"))) &&
      Number.isSafeInteger(p.cost) &&
      p.cost > 0 &&
      p.cost <= 9999999 &&
      validText(p.effect)
        ? {
            id: p.id,
            name: item.name,
            cost: p.cost,
            effect: p.effect,
            reason: "Confirm this card in Dota.",
            shortfall: 0,
            afterBuys: 0,
            ...(validText(p.parent) ? { parent: p.parent } : {}),
            ...(p.parentId ? { parentId: p.parentId } : {}),
          }
        : undefined;
    return {
      ...fresh(hero),
      ...(pin ? { pin } : {}),
      ...(r.cards
        ? {
            cards: Object.fromEntries(
              Object.entries(r.cards)
                .filter(
                  ([id, card]) =>
                    items.includes(id) &&
                    card &&
                    (validText(card.parent) || card.pinnable === false),
                )
                .map(([id, card]) => [
                  id,
                  {
                    ...(validText(card.parent) ? { parent: card.parent } : {}),
                    ...(card.pinnable === false ? { pinnable: false } : {}),
                  },
                ]),
            ),
          }
        : {}),
      ...(r.context
        ? { context: cleanContext(r.context, hero, library, souvenirs) }
        : {}),
      ...(Array.isArray(r.tools)
        ? {
            tools: r.tools
              .filter((id) => {
                const e = library.get(id);
                return e && isSpecialOffer(e);
              })
              .slice(-24),
          }
        : {}),
      ...(Array.isArray(r.augments)
        ? { augments: r.augments.filter(validText).slice(0, 24) }
        : {}),
      ...(r.effects
        ? {
            effects: Object.fromEntries(
              Object.entries(r.effects).filter(
                ([id, text]) => items.includes(id) && validText(text),
              ),
            ),
          }
        : {}),
      gold: r.gold,
      lives: r.lives,
      ...(r.livesKnown === true ? { livesKnown: true } : {}),
      gear: ids(r.gear, ["item", "ability"]),
      ...(r.positions
        ? {
            positions: Object.fromEntries(
              Object.entries(r.positions).filter(
                ([k, id]) =>
                  /^[0-8]$/.test(k) &&
                  !!id &&
                  library.get(id)?.kind === "item" &&
                  r.gear.includes(id),
              ),
            ),
          }
        : {}),
      souvenirs,
      items,
      choices,
      ...(r.choiceEffects
        ? {
            choiceEffects: Object.fromEntries(
              Object.entries(r.choiceEffects).filter(
                ([id, text]) => choices.includes(id) && validText(text),
              ),
            ),
          }
        : {}),
      sample: r.sample === true,
      round: r.round === "souvenir" ? "souvenir" : "shop",
      prices: Object.fromEntries(
        items.map((id) => [id, numberText(r.prices?.[id]) ? r.prices[id] : ""]),
      ),
    };
  } catch {
    return fresh(hero);
  }
}

// The UI is a ledger only. Record a purchase the player has already made,
// and forget stale quotes when a newly owned part may change the shop price.
export function record(
  draft: Draft,
  id: string,
  library: Map<string, Entry>,
): Draft {
  const free = draft.round === "souvenir",
    e = library.get(id);
  if (
    !e ||
    !(free ? draft.choices : draft.items).includes(id) ||
    (free &&
      e.kind !== "souvenir" &&
      !(e.kind === "upgrade" && e.key.startsWith("random_"))) ||
    (e.key === lifeKey && draft.lives >= 3)
  )
    return draft;
  const text = free ? "0" : draft.prices[id];
  if (
    !text ||
    !numberText(text) ||
    (!free && !draft.gold) ||
    Number(text) > Number(draft.gold)
  )
    return draft;
  const inventory = draft.gear.map((g) => library.get(g)!);
  if (e.kind !== "ability" && [...draft.gear, ...draft.souvenirs].includes(id))
    return draft;
  const result = { ...draft, prices: { ...draft.prices } };
  if (
    result.pin?.id === id ||
    result.pin?.parentId === id ||
    (e.kind === "item" && result.pin?.parent === e.name)
  )
    delete result.pin;
  if (draft.effects) {
    result.effects = { ...draft.effects };
    delete result.effects[id];
  }
  if (free) {
    result.choices = [];
    delete result.choiceEffects;
  } else {
    result.items = draft.items.filter((k) => k !== id);
    delete result.prices[id];
    result.gold = String(Number(draft.gold) - Number(text));
  }
  if (isSpecialOffer(e)) {
    // Buying a tool or loose amplifier has no effect on equipped augments yet.
    result.tools = [...(draft.tools ?? []), id].slice(-24);
  } else if (
    e.kind === "upgrade" ||
    (e.kind === "ability" && draft.effects?.[id])
  ) {
    result.augments = [
      ...(draft.augments ?? []),
      [e.name, free ? undefined : draft.effects?.[id]]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 140),
    ].slice(-24);
  }
  if (e.kind === "souvenir") {
    if (!draft.souvenirs.length)
      result.context = { ...draft.context, opener: id };
    result.souvenirs = [...draft.souvenirs, id];
    result.choices = result.choices.filter((k) => k !== id);
    result.items = result.items.filter((k) => k !== id);
    delete result.prices[id];
  } else if (e.key === lifeKey) {
    result.lives++;
    if (result.lives < 3) {
      result.items = [...draft.items];
      result.prices[id] = text;
    }
  } else if (e.kind !== "upgrade") {
    const used = usedParts(e, inventory);
    const kept = draft.gear.filter((k) => !used.has(library.get(k)!.key));
    result.gear = [...new Set([...kept, id])];
    if (draft.positions && e.kind === "item") {
      const remaining = Object.entries(draft.positions).filter(([, v]) =>
        kept.includes(v),
      );
      result.positions = Object.fromEntries(remaining);
      const first = Array.from({ length: 9 }, (_, i) => String(i)).find(
        (i) => !result.positions?.[i],
      );
      if (first !== undefined) result.positions[first] = id;
    }
    for (const other of result.items) {
      const offer = library.get(other)!;
      const parts = usedParts(offer, [e, ...inventory]);
      if (parts.has(e.key) || [...used].some((key) => parts.has(key)))
        delete result.prices[other];
    }
  }
  // Buying a main card also retires every component in its column. An
  // unrelated card (including a repeatable life) keeps its own metadata.
  if (draft.cards) {
    result.cards = { ...draft.cards };
    if (!result.items.includes(id)) delete result.cards[id];
    if (e.kind === "item") {
      result.items = result.items.filter((other) => {
        if (draft.cards?.[other]?.parent !== e.name) return true;
        delete result.cards?.[other];
        delete result.effects?.[other];
        delete result.prices[other];
        return false;
      });
    }
  }
  return result;
}
