import { eid } from "./context.ts";
import { targetAction, type Target } from "./targets.ts";
import type { Entry } from "./reference";
import type { Input, Offer, Situation } from "./shop";
import { isInventoryOnly } from "./strategy.ts";

const keys = new Set([
  "tool_cleanser",
  "tool_duplicator",
  "tool_extractor",
  "tool_upgrader",
  "support_all",
]);

export function isSpecialOffer(entry: Pick<Entry, "key" | "kind">) {
  return entry.kind === "upgrade" && keys.has(entry.key);
}

// Allow the two limited offers and the separate augment card on top of a full shop.
export function isToolId(id: string) {
  const [collection, kind, key] = id.split("/");
  return collection === "midway" && isSpecialOffer({ kind, key });
}
// Three parents, up to four distinct parts per column, plus the side
// column. Keep the overall search bounded, including up to three tools.
export const REGULAR_OFFERS = 16;
export const TOOL_OFFERS = 3;
export function shopCapacity(specialCount: number) {
  return REGULAR_OFFERS + Math.min(specialCount, TOOL_OFFERS);
}
export function scanCapacity(rows: { id: string }[]) {
  const count = rows.filter((row) => isToolId(row.id)).length;
  return count > TOOL_OFFERS ? 0 : shopCapacity(count);
}

// A socket tool acts on the selected roll. Inventory, the opener and
// end-of-run statistics alone do not identify a target or an empty socket.
export function specialRating(
  o: Offer,
  input: Input,
  s: Situation,
  targets: Target[] = [],
): { score: number; reasons: string[] } | undefined {
  if (!isSpecialOffer(o.entry)) return;
  const { key } = o.entry;
  const check = input.socket;
  const hold = (message: string) => ({ score: 0, reasons: [message] });
  if (input.round !== "shop" || o.cost === null || input.goldKnown === false)
    return hold("Check the current shop price and gold.");
  if (o.cost > input.gold)
    return hold(
      "This offer exceeds your current gold. Check again if it returns.",
    );
  const action = targetAction(key);
  const choice = targets.find((t) => t.action === action);
  if (choice) {
    if (choice.state !== "ready")
      return hold(choice.call + ". " + choice.reason);
    // A revealed loose card can differ from a concurrent shop offer.
    const power =
      /^(?:augment amplifier\s*·\s*)?(?:affix bonus|augment power)\s*:?\s*\+\s*(15|25|35)%$/i.exec(
        o.effect?.trim() ?? "",
      );
    if (key === "support_all" && (!power || choice.pending))
      return hold("Confirm the Amplifier card and its bonus before buying.");
    const score =
      key === "tool_cleanser"
        ? 86
        : key === "tool_duplicator"
          ? 84
          : Math.min(
              92,
              50 + 9 * (choice.useful ?? 0) + (Number(power![1]) - 15) / 2,
            );
    return {
      score,
      reasons: [
        choice.call + ". " + choice.reason,
        ...(key !== "tool_cleanser" && choice.effect ? [choice.effect] : []),
      ],
    };
  }
  const host = s.active.find(
    (e) => !isInventoryOnly(e) && eid(e) === check?.host,
  );
  if (!check || !host)
    return hold(
      key === "tool_cleanser"
        ? "Confirm an attached penalty on an active item. The Cleanser destroys a fully Eldritch augment."
        : "Select an active item and confirm its sockets first.",
    );
  if (check.curse === "full" && key === "tool_cleanser")
    return hold(
      "The Cleanser would destroy the fully Eldritch augment on " +
        host.name +
        ".",
    );
  const core = check.core?.trim();
  if (
    !Number.isSafeInteger(check.total) ||
    !Number.isSafeInteger(check.useful) ||
    check.total < 1 ||
    check.total > 8 ||
    check.useful < 0 ||
    check.total < check.useful
  )
    return hold("Confirm the occupied sockets on " + host.name + ".");
  const target = core ? core + " on " + host.name : host.name;
  if (key === "tool_cleanser") {
    if (check.curse !== "attached")
      return hold(
        "Only cleanse a confirmed penalty attached to a normal augment.",
      );
    return {
      score: 86,
      reasons: [
        "Remove the attached Eldritch penalty from " +
          target +
          " while keeping the augment.",
      ],
    };
  }
  if (!check.useful || (!core && key !== "support_all"))
    return hold("Confirm a useful socketed augment on " + host.name + ".");
  if (key === "tool_extractor")
    return hold(
      "Recover " +
        target +
        " before replacing the item only if you have a compatible destination. Extraction returns the augment to inventory.",
    );
  if (check.curse !== "none")
    return hold(
      check.curse === "attached"
        ? "Review the attached penalty on " +
            target +
            " before investing in it."
        : "Check " + target + " for Eldritch effects before investing.",
    );
  if (key === "tool_upgrader") {
    if (!check.upgradable)
      return hold("Check whether " + target + " can still be upgraded.");
    return { score: 78, reasons: ["Upgrade " + target + " in place."] };
  }
  if (!check.open || input.context?.fullSockets?.includes(check.host))
    return hold("Confirm a compatible free socket on " + host.name + ".");
  if (key === "tool_duplicator")
    return {
      score: 84,
      reasons: [
        "Copy " + target + ". Confirm the copy fits in the open socket.",
      ],
    };
  // Unknown tiers, partial reads and a second line with an unverified
  // drawback stay in review. Never derive amplifier power from its price.
  if (check.useful < 2)
    return hold(
      "Check for two or more valuable rolls together on one item before buying the Amplifier.",
    );
  const power =
    /^(?:augment amplifier\s*·\s*)?(?:affix bonus|augment power)\s*:?\s*\+\s*(15|25|35)%$/i.exec(
      o.effect?.trim() ?? "",
    );
  if (!power)
    return hold(
      "Check the Amplifier’s signed bonus and any drawback on the card.",
    );
  return {
    score: Math.min(92, 50 + 9 * check.useful + (Number(power[1]) - 15) / 2),
    reasons: [
      "Socket on " +
        host.name +
        " for +" +
        power[1] +
        "% to the other augments there" +
        (core ? ", including " + core : "") +
        ".",
      check.useful + " useful augments confirmed on this item.",
    ],
  };
}
