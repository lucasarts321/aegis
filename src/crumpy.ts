import type { OfferRead, Scan, Word } from "./vision";

// A Crumpy footer is the price of choosing the card. For a random augment
// it gives no information about the roll itself or which souvenir gets it.
const stats = new Map(
  [
    "Intelligence",
    "Agility",
    "Strength",
    "All stats",
    "Damage",
    "Attack speed",
    "Movement speed",
    "Spell amplification",
    "Max health",
    "Max mana",
    "Shop item cost",
    // The free cards and the random augment word their costs differently.
    "Base attack damage",
    "Health",
    "Mana",
  ].map((name) => [name.toUpperCase(), name]),
);
// These lose a percentage on a souvenir card and a flat amount on an augment.
const either = new Set(["Movement speed", "Attack speed"]);
const percent = new Set([
  "Base attack damage",
  "Spell amplification",
  "Max health",
  "Max mana",
  "Shop item cost",
]);

function readLine(words: Word[], card: OfferRead, scale: number) {
  // The title and the bottom stripe can move a few pixels when hovered.
  // Keep the stripe narrow to exclude the card description and neighbours.
  const tokens = words
    .filter(
      (w) =>
        w.h >= 8 * scale &&
        w.h <= 23 * scale &&
        w.w > 0 &&
        Math.abs(w.x + w.w / 2 - card.x) < 175 * scale &&
        Math.abs(w.y + w.h / 2 - card.y - 401 * scale) < 15 * scale,
    )
    .sort((a, b) => a.x - b.x);
  const line = tokens
    .map((w) => w.text.trim())
    .join(" ")
    .toUpperCase()
    .replace(/[−–]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/([+-])\s+(\d)/g, "$1$2")
    .replace(/(\d)\s+%/g, "$1%")
    .replace(/\.$/, "");
  if (!line) return;
  const markup = /^SHOP ITEMS COST ([1-9]\d?%) MORE GOLD$/.exec(line);
  if (markup) return { effect: "Shop item cost +" + markup[1] };
  const lose = /^LOSE ([1-9]\d{0,2}%?) ([A-Z ]+)$/.exec(line);
  const signed = /^([A-Z ]+?)\s*:?\s*([+-][1-9]\d{0,2}%?)$/.exec(line);
  const stat = stats.get(lose?.[2] ?? signed?.[1] ?? "");
  const amount = lose ? "-" + lose[1] : signed?.[2];
  if (
    stat &&
    amount &&
    (either.has(stat)
      ? amount.endsWith("%") || !!signed
      : percent.has(stat) === amount.endsWith("%")) &&
    (stat === "Shop item cost") === amount.startsWith("+")
  ) {
    return { effect: stat + " " + amount };
  }
  if (/^SHOP ITEMS COST MORE GOLD$/.test(line))
    return { partial: "Shop item cost" };
  // Full-frame OCR occasionally skips the amount entirely. Only a
  // second, complete read of the same stat can fill that gap.
  return { partial: stats.get(line.replace(/^LOSE /, "").replace(/:$/, "")) };
}

export function crumpyCosts(
  scan: Scan,
  cards: OfferRead[],
  headerY: number,
  starter = false,
) {
  if (
    cards.length !== 3 ||
    cards.filter((c) => c.id.startsWith("midway/souvenir/")).length !==
      (starter ? 3 : 2) ||
    cards.filter((c) => /^midway\/upgrade\/random_(rare|legendary)$/.test(c.id))
      .length !== (starter ? 0 : 1)
  )
    return false;
  const scale = scan.height / 1440;
  const ordered = [...cards].sort((a, b) => a.x - b.x);
  if (
    ordered.some(
      (c, i) =>
        Math.abs(c.y - headerY - 86 * scale) > 14 * scale ||
        Math.abs(c.x - scan.width / 2 - (-208 + 422 * i) * scale) > 20 * scale,
    )
  )
    return false;
  for (const card of ordered) {
    const reads = [scan.words, scan.componentWords ?? []]
      .map((ws) => readLine(ws, card, scale))
      .filter((r) => !!r);
    const effect = reads.find((r) => r.effect)?.effect;
    if (
      !effect ||
      reads.some(
        (r) =>
          r.effect !== effect &&
          (!r.partial || !effect.startsWith(r.partial + " ")),
      )
    )
      continue;
    card.effect = effect;
  }
  // A doubtful title keeps the screen in review, but the costs of the other
  // cards were read from their own rows and still count.
  return ordered.every((card) => !!card.effect && card.confidence >= 0.94);
}
