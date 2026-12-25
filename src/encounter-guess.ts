import type { Choice, Npc, RescueBoard } from "./rescue-read";
import type { Entry } from "./reference";
import type { Scan, Word } from "./vision";
import { readRescue } from "./rescue-read.ts";

// The exact reader needs every card. This one names the encounter from what is
// left when a model, tooltip or animation hides part of the panel. Its boards
// are never reliable and always list what could not be confirmed.
//
// Card names and fixed amounts come from the English game text. A fixed amount
// that was not read is shown and listed as one to check. Prices, gold payouts
// and rolled attributes vary, so they are never filled in.
type Known = {
  title: string;
  key?: string;
  name: string;
  effect: string;
  /** What to check by eye when this card was not read. */
  varies?: "price" | "amount" | "attributes";
};
type Panel = { intro: string; cards: Known[]; fixed?: boolean };
const leave: Known = {
  title: "leave",
  key: "leave",
  name: "Leave",
  effect: "Keep current build",
};
const gold: Known = {
  title: "takethegold",
  key: "gold",
  name: "Take the Gold",
  effect: "Gold amount not read",
  varies: "amount",
};
const card = (
  title: string,
  key: string | undefined,
  name: string,
  effect: string,
  varies?: Known["varies"],
): Known => ({ title, key, name, effect, varies });

const saved = "thanksforsavingme";
export const panels: Record<Npc, Panel> = {
  Zappy: {
    intro: saved,
    fixed: true,
    cards: [
      card(
        "spellamplificationaugment",
        "spell_amp",
        "Spell Amplification",
        "+8% spell amplification",
      ),
      card(
        "magicresistanceaugment",
        "magic_resistance",
        "Magic Resistance",
        "+15% magic resistance",
      ),
      gold,
    ],
  },
  Tubby: {
    intro: saved,
    fixed: true,
    cards: [
      card(
        "growaugment",
        undefined,
        "Grow Augment",
        "+25% max HP / -15 movement speed",
      ),
      card(
        "shrinkaugment",
        undefined,
        "Shrink Augment",
        "+65 movement speed / -10% max HP",
      ),
      gold,
    ],
  },
  Keeno: {
    intro: saved,
    fixed: true,
    cards: [
      card(
        "cooldownreductionaugment",
        "cooldown_reduction",
        "Cooldown Reduction",
        "+9% cooldown reduction / -30 area of effect",
      ),
      card(
        "areaofeffectaugment",
        "aoe_bonus",
        "Area of Effect",
        "+65 area of effect / -8% cooldown reduction",
      ),
      gold,
    ],
  },
  Splashy: {
    intro: saved,
    fixed: true,
    cards: [
      card(
        "plungeaugment",
        "plunge",
        "Plunge Augment",
        "+30 / -20 attributes",
        "attributes",
      ),
      card(
        "splashaugment",
        "splash",
        "Splash Augment",
        "+10 / -5 attributes",
        "attributes",
      ),
      gold,
    ],
  },
  Bashy: {
    intro: saved,
    fixed: true,
    cards: [
      card(
        "glasscannonaugment",
        "glass_cannon",
        "Glass Cannon",
        "+10% damage dealt / +10% damage taken",
      ),
      gold,
    ],
  },
  Fortuna: {
    intro: saved,
    fixed: true,
    cards: [
      card(
        "reachforthechest",
        "random_gold",
        "Reach for the Chest",
        "100–1,000 gold",
      ),
      card("safeoption", "safe", "Safe Option", "+300 gold"),
    ],
  },
  Pogo: {
    intro: saved,
    fixed: true,
    cards: [
      card(
        "randomaugment",
        undefined,
        "Random Augment",
        "Random augment and rarity",
      ),
      card("augmentupgrader", undefined, "Augment Upgrader", "+1 rarity"),
      card(
        "2augmentcleansers",
        undefined,
        "2 Augment Cleansers",
        "2 Eldritch cleanses",
      ),
    ],
  },
  Doozy: {
    intro: "takewhatyoulick",
    fixed: true,
    cards: [
      card(
        "+1itemchargeaugment",
        "item_extra_charge",
        "+1 Item Charge",
        "One extra use",
        "price",
      ),
      card(
        "augmentamplifier",
        "universal_amplifier",
        "Augment Amplifier",
        "Boost other augments",
        "price",
      ),
      leave,
    ],
  },
  Smitty: {
    intro: "augmentarchitect",
    fixed: true,
    cards: [
      card(
        "tuneaugments",
        "reroll",
        "Tune Augments",
        "One random target, same rarities",
        "price",
      ),
      leave,
    ],
  },
  Ditto: {
    intro: "augmentduplicator",
    fixed: true,
    cards: [
      card(
        "duplicateaugment",
        "duplicate",
        "Duplicate Augment",
        "Copy a random augment",
        "price",
      ),
      leave,
    ],
  },
  Recycleseus: {
    intro: "gotsomethingforthescrapheap",
    fixed: true,
    cards: [
      card(
        "scrapitem",
        "scrap",
        "Scrap Item",
        "Recover all augments / Destroys item",
      ),
      leave,
    ],
  },
  // These four show different cards on different visits. Only cards that were
  // actually seen are listed for them.
  Shifty: {
    intro: "thecontrabandit",
    cards: [
      card(
        "fillaugmentslots",
        "fill",
        "Fill Augment Slots",
        "Fill empty sockets / Item gone for 2 stages",
        "price",
      ),
      card(
        "collectyour",
        "collect",
        "Collect Item",
        "Retrieve your item with filled sockets",
      ),
      leave,
    ],
  },
  Asmodeal: {
    intro: "faustianfleamarket",
    cards: [
      card("gold", "trade_gold", "Gold", "Gold / -1 max life slot", "amount"),
      card(
        "hexedbargainaugment",
        "trade_shop_discount",
        "Hexed Bargain",
        "-10% shop cost / -1 max life slot, -15% max mana",
      ),
      card(
        "unwaveringcondition",
        "trade_unwavering_condition",
        "Unwavering Condition",
        "Unwavering Condition / -1 max life slot",
      ),
      leave,
    ],
  },
  Eggmund: {
    intro: "ihaveaquestforyou",
    cards: [
      card(
        "taketheegg",
        "take_egg",
        "Take the Egg",
        "Gold after boss / Less healing, breaks on death",
        "amount",
      ),
      card(
        "turnintheegg",
        "turn_in_egg",
        "Turn in the Egg",
        "Gold now",
        "amount",
      ),
      card(
        "doubleornothing",
        "double_or_nothing",
        "Double or Nothing",
        "More gold after boss / Lose payout if broken",
        "amount",
      ),
      leave,
    ],
  },
  Rubick: {
    intro: "thegrandmagus",
    cards: [
      card(
        "purchasethetome",
        "tome",
        "Purchase the Tome",
        "Tome of Aghanim",
        "price",
      ),
      card(
        "purchasethescroll",
        "scroll",
        "Purchase the Scroll",
        "Scroll of Aghanim",
        "price",
      ),
      card(
        "rathercurious",
        "give_item",
        "Offer an Item",
        "Verify the item and payout",
      ),
      leave,
    ],
  },
  Crumpy: {
    intro: "chooseyourreward",
    cards: [
      card(
        "receivearandomsouvenir",
        "random_souvenir",
        "Random Souvenir",
        "Outcome unknown",
      ),
      card(
        "tradeyour",
        "trade_souvenir",
        "Trade Souvenir",
        "New souvenir / Give up a current one",
      ),
      leave,
    ],
  },
};
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9+]/g, "");

export function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
    row = next;
  }
  return row[b.length];
}
// Part of a long name still identifies it when a tooltip covers the rest.
function same(read: string, known: string) {
  if (read === known) return true;
  if (read.length < 5) return false;
  if (known.length < 9)
    return distance(read, known, 1) <= Number(known.length > 5);
  if (distance(read, known, 2) <= 2) return true;
  return read.length >= 8 && known.length < 25 && read.startsWith(known);
}
export function sharesPhrase(read: string, known: string, size = 7) {
  for (let i = 0; i + size <= read.length; i++)
    if (known.includes(read.slice(i, i + size))) return true;
  return false;
}

type Box = { x: number; y: number; h: number; text: string };
function boxes(scan: Scan): Box[] {
  const s = 1440 / scan.height;
  return scan.words.flatMap((w: Word) => {
    const h = w.h * s,
      x = (w.x + w.w / 2 - scan.width / 2) * s,
      y = (w.y + w.h / 2) * s;
    return w.w > 0 && h >= 8 && h <= 60 && Math.abs(x) < 925
      ? [{ x, y, h, text: w.text.trim() }]
      : [];
  });
}
function text(
  list: Box[],
  x: number,
  radius: number,
  from: number,
  to: number,
) {
  const lines: Box[][] = [];
  for (const b of list
    .filter((b) => Math.abs(b.x - x) < radius && b.y >= from && b.y <= to)
    .sort((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (!line || b.y - line[0].y > 10) lines.push([b]);
    else line.push(b);
  }
  return plain(
    lines
      .flatMap((l) => l.sort((a, b) => a.x - b.x))
      .map((b) => b.text)
      .join(""),
  );
}

type Match = { npc: Npc; seen: Known[]; score: number };
function identify(words: Box[]): Match | undefined {
  let best: Match | undefined,
    tie = false;
  // Crumpy also uses a wider layout with a higher heading.
  const layouts = [3, 2, 1, 4].flatMap((count) => [
    { count, step: 341, top: 475, title: 601 },
    { count, step: 422, top: 430, title: 556 },
  ]);
  for (const { count, step, top, title } of layouts) {
    const left = (-step * count) / 2;
    const head = text(words, left, 134, top - 20, top + 19),
      intro = text(words, left, 187, top + 24, top + 60);
    const titles = Array.from({ length: count }, (_, i) => {
      const x = 215 + (i - (count - 1) / 2) * step;
      return [
        text(words, x, step / 2 - 12, title - 14, title + 9),
        text(words, x, step / 2 - 12, title - 14, title + 26),
        text(words, x, step / 2 - 12, title - 14, title + 55),
      ];
    });
    for (const npc of Object.keys(panels) as Npc[]) {
      if ((step === 422) !== (npc === "Crumpy") && step === 422) continue;
      const known = panels[npc];
      if (known.fixed && known.cards.length !== count) continue;
      const name = plain(npc);
      const named = head === name || (name.length > 4 && same(head, name));
      const greeted = sharesPhrase(intro, known.intro);
      const seen = known.cards.filter((c) =>
        titles.some((reads) =>
          reads.some(
            (r) =>
              same(r, c.title) ||
              (/^(?:tradeyour|collectyour|rathercurious|receivearandomsouvenir)$/.test(
                c.title,
              ) &&
                r.startsWith(c.title)),
          ),
        ),
      );
      const unique = seen.filter((c) => c !== leave && c !== gold).length;
      // Two independent clues in their own places. A lone name or a lone card
      // title also appears in quest lists, chat and tooltips.
      const clues = Number(named) + Number(greeted) + unique;
      if (!seen.length || !(named || greeted) || clues < 2) continue;
      const score = clues * 2 + seen.length + Number(head === name);
      if (!best || score > best.score) {
        best = { npc, seen, score };
        tie = false;
      } else if (score === best.score && best.npc !== npc) tie = true;
    }
  }
  return tie ? undefined : best;
}

const wording = {
  price: "price",
  amount: "gold amount",
  attributes: "attributes",
};
export function suggestEncounter(
  scan: Scan,
  entries?: readonly Entry[],
): RescueBoard | undefined {
  const exact = readRescue(scan, entries);
  if (exact?.reliable) return exact;
  if (!(scan.width > 0 && scan.height > 0)) return exact;
  const words = boxes(scan);
  // The shop and socket prompts are read elsewhere and take precedence.
  if (
    words.some(
      (w) =>
        (w.x > 280 &&
          w.y > 903 &&
          w.y < 963 &&
          /choose|socket/i.test(w.text)) ||
        (w.y < 420 && /^total:?$/i.test(w.text)),
    )
  )
    return exact;
  const found = identify(words);
  if (!found || (exact && exact.npc !== found.npc)) return exact;
  const { npc, seen } = found,
    known = panels[npc];
  const read = new Map((exact?.choices ?? []).map((c) => [c.name, c] as const));
  const unsure: string[] = [];
  const listed = known.fixed
    ? known.cards
    : known.cards.filter((c) => seen.includes(c));
  const choices = listed.map((c): Choice => {
    const verified = read.get(c.name);
    if (verified) return verified;
    if (c !== leave)
      unsure.push(
        c === gold
          ? "the gold amount"
          : c.name +
              (c.varies
                ? " " + wording[c.varies]
                : /\d/.test(c.effect)
                  ? " amounts"
                  : ""),
      );
    return {
      ...(c.key ? { key: c.key } : {}),
      name: c.name,
      effect: c.effect,
    };
  });
  for (const c of exact?.choices ?? [])
    if (!choices.some((x) => x.name === c.name)) choices.push(c);
  return {
    npc,
    choices,
    reliable: false,
    unsure: unsure.length ? unsure : ["the rest of the panel"],
  };
}
