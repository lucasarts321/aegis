// One inspected active item. Inventory slots, socket counts and compatible
// active abilities cannot be inferred from one another.
export type SocketCheck = {
  host: string;
  core: string;
  useful: number;
  total: number;
  open: boolean;
  curse: "unknown" | "none" | "attached" | "full";
  charge: boolean;
  upgradable: boolean;
};

type EventContext = {
  socket?: SocketCheck;
  hostName?: string;
  gold?: number;
  prices: Record<string, number>;
  danger: boolean;
};
type Advice = { call: string; reason: string; notes: string[] };
type EventOffer = { key: string; name: string; paid: boolean };
type RewardEvent = {
  id: string;
  name: string;
  window: string;
  description: string;
  offers: EventOffer[];
};

// Round windows from Valve's dark_carnival_game_mode.vdata. Events are
// possibilities, not predictions. Dialogs in DC Build Brain distinguish paid
// NPC options from rescue rewards. Require the player's current quote.
// See https://midwaymadness.org/npcs and https://midwaymadness.org/augments
const rescue = "Rescue · R2–3, 6–8 or 11–13";
const offer = (key: string, name: string, paid = false) => ({
  key,
  name,
  paid,
});
const gold = offer("gold", "Take the Gold");
function inventory(id: string, name: string, description: string): RewardEvent {
  return {
    id,
    name,
    window: "In inventory",
    description,
    offers: [offer(id, name)],
  };
}

export const events: RewardEvent[] = [
  {
    id: "ditto",
    name: "Ditto",
    window: "R7–13",
    description: "Choose an item. Ditto copies a random augment on it.",
    offers: [offer("duplicate", "Duplicate Augment", true)],
  },
  {
    id: "doozy",
    name: "Doozy",
    window: "R12–13",
    description:
      "Compare boosting other augments on one item with an extra use of its active.",
    offers: [
      offer("universal_amplifier", "Augment Amplifier", true),
      offer("item_extra_charge", "+1 Item Charge", true),
    ],
  },
  {
    id: "pogo",
    name: "Pogo",
    window: rescue,
    description:
      "Choose one rescue reward. A tool lets you pick the target later.",
    offers: [
      offer("buy", "Augment Upgrader"),
      offer("buy_cleanse_tool", "2 Augment Cleansers"),
      offer("random_affix", "Random Augment"),
    ],
  },
  inventory(
    "duplicator",
    "Augment Duplicator",
    "This tool lets you select the exact augment to copy.",
  ),
  inventory(
    "amplifier",
    "Augment Amplifier",
    "Boost other augments on this item by 15%, 25% or 35% at Uncommon, Rare or Legendary.",
  ),
  inventory(
    "cleanser",
    "Augment Cleanser",
    "Remove an attached Eldritch penalty. Cleansing a fully Eldritch augment destroys it.",
  ),
  inventory(
    "upgrader",
    "Augment Upgrader",
    "Raise one eligible augment by one rarity tier.",
  ),
  inventory(
    "extractor",
    "Augment Extractor",
    "Return one socketed augment to inventory and keep the item.",
  ),
  {
    id: "smitty",
    name: "Smitty",
    window: "R8–13",
    description:
      "Retune every augment on one item to a single random ability or souvenir. Rarities stay the same.",
    offers: [offer("reroll", "Tune Augments", true)],
  },
  {
    id: "shifty",
    name: "Shifty",
    window: "R5–10 · returns in 2 stages",
    description:
      "Leave an item for two stages. Shifty fills its empty sockets.",
    offers: [offer("fill", "Fill Augment Slots", true)],
  },
  {
    id: "recycleseus",
    name: "Recycleseus",
    window: "R9–13",
    description: "Recover every socketed augment by destroying the item.",
    offers: [offer("scrap", "Scrap Item")],
  },
  {
    id: "zappy",
    name: "Zappy",
    window: rescue,
    description:
      "Choose +15% magic resistance, +8% spell amplification or gold.",
    offers: [
      offer("magic_resistance", "Magic Resistance"),
      offer("spell_amp", "Spell Amplification"),
      gold,
    ],
  },
  {
    id: "tubby",
    name: "Tubby",
    window: rescue,
    description:
      "Grow adds 25% max HP at the cost of 15 move speed. Shrink adds 65 speed but costs 10% max HP.",
    offers: [offer("grow", "Grow"), offer("shrink", "Shrink"), gold],
  },
  {
    id: "bashy",
    name: "Bashy",
    window: rescue,
    description:
      "Glass Cannon increases both damage dealt and damage taken by 10%.",
    offers: [offer("glass_cannon", "Glass Cannon"), gold],
  },
  {
    id: "keeno",
    name: "Keeno",
    window: rescue,
    description:
      "Gain 9% cooldown reduction for 30 less area, or 65 area for 8% less cooldown reduction.",
    offers: [
      offer("cooldown_reduction", "Cooldown Reduction"),
      offer("aoe_bonus", "Area of Effect"),
      gold,
    ],
  },
  {
    id: "splashy",
    name: "Splashy",
    window: rescue,
    description:
      "Plunge trades +30 of one attribute for −20 of another. Splash trades +10 for −5.",
    offers: [offer("plunge", "Plunge"), offer("splash", "Splash"), gold],
  },
  {
    id: "asmodeal",
    name: "Asmodeal",
    window: "R2–9",
    description:
      "The displayed deal costs one maximum life slot. Check which reward is actually offered.",
    offers: [
      offer("trade_gold", "Gold"),
      offer("trade_shop_discount", "Hexed Bargain"),
      offer("trade_unwavering_condition", "Unwavering Condition"),
    ],
  },
  {
    id: "fortuna",
    name: "Fortuna",
    window: rescue,
    description: "Take 300 gold or open a chest worth 100 to 1,000 gold.",
    offers: [
      offer("safe", "Safe Option"),
      offer("random_gold", "Reach for the Chest"),
    ],
  },
  {
    id: "eggmund",
    name: "Eggmund",
    window: "R1 or R6 · Joker and above",
    description:
      "The Fragile Egg cuts healing by 25%. A death breaks it even if you have extra lives.",
    offers: [
      offer("take_egg", "Take the Egg"),
      offer("turn_in_egg", "Turn in the Egg"),
      offer("double_or_nothing", "Double or Nothing"),
    ],
  },
  {
    id: "rubick",
    name: "Rubick",
    window: "Insanity · Hidden round",
    description: "Check which purchases or trades are available on this visit.",
    offers: [
      offer("tome", "Purchase the Tome", true),
      offer("scroll", "Purchase the Scroll", true),
      offer("give_item", "Offer an Item"),
    ],
  },
];

const advice = (call: string, reason: string, ...notes: string[]): Advice => ({
  call,
  reason,
  notes,
});
const count = (n: unknown): n is number =>
  Number.isSafeInteger(n) && Number(n) >= 0;
const fullCurse = "Cleansing a fully Eldritch augment destroys it.";
const checkAmplifier = () =>
  advice(
    "Inspect the Eldritch effect",
    "Check the other rolls on this item for penalties before amplifying them.",
    fullCurse,
  );
const inspect =
  "Confirm the active item, its occupied sockets and the rolls you want to keep.";
const needRoom = "Confirm a free socket on this item before committing.";
const survival = "Keep gold for survival";

// Keep quotes specific to this event. A missing price never becomes a free tool.
function blockSpend(c: EventContext, offer: EventOffer): Advice | undefined {
  const price = c.prices[offer.key];
  if (!count(price) || price === 0)
    return advice(
      "Check the offer",
      "Enter the displayed price for " + offer.name + ".",
    );
  if (!count(c.gold))
    return advice(
      "Check your gold",
      "Confirm your balance before spending " + price + " gold.",
    );
  if (c.gold < price)
    return advice(
      "Save your gold",
      "You need " + (price - c.gold) + " more gold for " + offer.name + ".",
    );
}

function doozy(
  c: EventContext,
  s: SocketCheck,
  host: string,
  event: RewardEvent,
): Advice {
  const [amp, charge] = event.offers;
  const stacked = s.useful >= 2;
  const canAmplify = s.useful > 0 && s.curse === "none";
  const options = (stacked ? [amp, charge] : [charge, amp]).filter((o) =>
    o === amp ? canAmplify : s.charge,
  );
  if (!options.length && s.useful) return checkAmplifier();
  if (!options.length)
    return advice(
      "Check another item",
      "Look for useful rolls together or a confirmed active that accepts a charge.",
    );
  const pick = options.find((o) => !blockSpend(c, o));
  if (!pick) return blockSpend(c, options[0])!;
  const price = c.prices[pick.key];
  const note =
    price +
    " gold leaves " +
    (c.gold! - price) +
    ". Keep enough for the next fight.";
  if (pick === charge)
    return advice(
      "Take +1 Item Charge",
      "Use it on " +
        host +
        " if a second activation matters in the next fight.",
      note,
    );
  return advice(
    "Take Augment Amplifier",
    "Boost " +
      s.useful +
      " valuable " +
      (stacked ? "rolls" : "roll") +
      " on " +
      host +
      ".",
    note,
    "Only other augments on this item benefit. Check any attached penalties.",
  );
}

export function adviseEvent(id: string, c: EventContext): Advice {
  const event = events.find((e) => e.id === id);
  if (!event)
    return advice("Check the event", "Select the NPC or tool that is visible.");
  const s = c.socket;
  const core = s?.core.trim() || "";
  const host = c.hostName?.trim() || "this item";
  const valid =
    s &&
    !!s.host.trim() &&
    count(s.total) &&
    count(s.useful) &&
    s.useful <= s.total;

  if (c.danger && event.offers.some((o) => o.paid))
    return advice(
      survival,
      "At zero lives, cover the next fight before paying for an optional reward.",
    );
  if (id === "fortuna")
    return advice(
      "Take the guaranteed 300",
      "Only risk the chest if you can still afford your plan with 100 gold.",
    );
  if (id === "eggmund")
    return advice(
      c.danger ? "Avoid risking the egg" : "Choose a safe carrier",
      "Take it only if you can avoid death through the next boss.",
      "On return, turn it in to secure the team payout before risking another boss.",
    );
  if (id === "rubick") {
    const quote = event.offers.find(
      (o) => o.paid && c.prices[o.key] > 0 && !blockSpend(c, o),
    );
    if (!quote)
      return advice(
        "Check Rubick’s offer",
        "Enter the current price or verify the payout before trading a spare augment.",
      );
    return advice(
      quote.key === "tome" ? "Consider the Tome" : "Consider the Scroll",
      quote.key === "tome"
        ? "Keep the Tome unused if your team wants the hidden boss."
        : "Use the Shard upgrade for three stages.",
      c.prices[quote.key] +
        " gold leaves " +
        (c.gold! - c.prices[quote.key]) +
        ".",
    );
  }
  if (id === "asmodeal")
    return advice(
      "Keep your life slot",
      c.danger
        ? "At zero lives, protect your ability to recover."
        : "Every deal reduces your maximum lives for the run.",
      "Hexed Bargain cuts shop costs by 10% and max mana by 15%.",
    );
  if (id === "cleanser" && s?.curse === "full")
    return advice("Do not cleanse", fullCurse);
  if (id === "pogo") {
    if (valid && s.total && s.curse === "attached")
      return advice(
        "Take 2 Augment Cleansers",
        "Clean the attached penalty on " +
          host +
          " while keeping the normal augment.",
        fullCurse,
      );
    if (valid && core && s.useful && s.upgradable && s.curse === "none")
      return advice(
        "Take Augment Upgrader",
        "Raise " + core + " on " + host + " by one rarity tier.",
      );
    return advice(
      "Keep an Upgrader for later",
      "No immediate target is confirmed. A random augment also rolls a random rarity.",
      fullCurse,
    );
  }
  if (id === "bashy")
    return advice(
      "Take the gold",
      c.danger
        ? "At zero lives, avoid the extra incoming damage."
        : "Only trade for Glass Cannon if you can absorb another 10% damage and have a socket.",
    );
  if (id === "splashy")
    return advice(
      "Check both attribute trades",
      "Favor gold unless the displayed gain helps your build and you can socket it.",
      c.danger
        ? "Avoid losing strength at zero lives."
        : "Splash risks a smaller loss than Plunge.",
    );
  if (id === "keeno")
    return advice(
      "Check your main spell",
      "Favor cooldown reduction if the smaller area still covers the wave. Take gold without room or if both costs hurt.",
    );
  if (id === "zappy" || id === "tubby") {
    if (!valid || !s.open)
      return advice(
        "Check for a socket",
        "Take gold for immediate value if you cannot equip the reward.",
      );
    if (id === "zappy")
      return advice(
        "Favor Magic Resistance",
        "Add 15% magic resistance on " + host + " for the next fight.",
        c.danger
          ? "Protect your last chance to survive."
          : "Consider spell amplification instead if defense is covered and spell damage is lacking.",
      );
    return advice(
      "Favor Grow if you can dodge",
      "Gain 25% max HP for 15 less move speed. Take gold if slower movement puts you at risk.",
    );
  }
  if (!valid) return advice("Inspect an item", inspect);
  if (core && !s.useful && id !== "cleanser")
    return advice(
      "Check the socket counts",
      "Include the key augment in both counts, or clear its name if it has no value.",
    );

  if (id === "shifty") {
    if (s.useful)
      return advice(
        "Keep " + host,
        "You would lose access to your valuable rolls for two stages.",
      );
    if (!s.open) return advice("Check another item", needRoom);
    return (
      blockSpend(c, event.offers[0]) ??
      advice(
        "Only lend a spare item",
        "You must survive two stages without " +
          host +
          ". Check both fights before handing it over.",
        "Keep the item if you need a free socket for a planned roll.",
      )
    );
  }
  if (id === "doozy")
    return s.open
      ? doozy(c, s, host, event)
      : advice("Check another item", needRoom);
  if (!s.total)
    return advice(
      "Check another item",
      "There are no occupied sockets on " + host + ".",
    );
  if (id === "recycleseus")
    return advice(
      "Keep " + host + " until replaced",
      "Scrapping destroys the item to recover all its augments.",
      "Confirm inventory space and the destination for each roll first.",
    );
  if (id === "smitty") {
    if (s.useful)
      return advice(
        "Protect " + (core || host),
        "Tuning replaces every roll and the new target is random.",
      );
    return (
      blockSpend(c, event.offers[0]) ??
      advice(
        "Consider tuning " + host,
        "Only spend on valuable rarities you can afford to reroll. One random ability or souvenir gets every roll.",
      )
    );
  }
  if (id === "cleanser") {
    if (s.curse === "attached")
      return advice(
        "Cleanse the attached penalty",
        "Keep the normal augment on " +
          host +
          " and remove its Eldritch penalty.",
        fullCurse,
      );
    return advice(
      "Hold the Cleanser",
      s.curse === "unknown"
        ? "Confirm an attached Eldritch penalty first."
        : "There is no confirmed curse to remove.",
      fullCurse,
    );
  }
  if (!s.useful)
    return advice(
      "Hold for a stronger roll",
      "No valuable augment is marked on " + host + ".",
    );
  if (id === "amplifier") {
    if (!s.open) return advice("Check another item", needRoom);
    if (s.curse !== "none") return checkAmplifier();
    if (s.useful < 2)
      return advice(
        "Compare other items",
        "Look for multiple valuable rolls sharing one item with room for the Amplifier.",
      );
    return advice(
      "Amplify " + host,
      "You marked " +
        s.useful +
        " useful rolls on this item. Check penalties before socketing.",
    );
  }
  if (id === "ditto") {
    if (!s.open) return advice("Check another item", needRoom);
    if (s.useful < s.total)
      return advice(
        "Isolate the best roll",
        "Only " +
          s.useful +
          " of " +
          s.total +
          " augments are marked useful. Ditto can copy any one at random.",
        "Try an item containing only your best roll and a free socket.",
      );
    if (s.curse !== "none")
      return advice(
        "Inspect the Eldritch effect",
        "Check all candidates before paying for a random copy.",
        fullCurse,
      );
    return (
      blockSpend(c, event.offers[0]) ??
      advice(
        "Duplicate on " + host,
        s.total === 1 && core
          ? core + " is the only marked roll on this item."
          : "All marked rolls are valuable. Ditto selects one at random.",
        "Check that another copy of the effect will help.",
      )
    );
  }
  if (!core)
    return advice(
      "Name the target",
      "Choose the valuable augment on " + host + " before using the tool.",
    );
  if (id === "extractor")
    return advice(
      "Move " + core + " only if needed",
      "Extraction frees its socket and keeps " +
        host +
        ". Confirm inventory room and a destination first.",
    );
  if (s.curse !== "none")
    return advice(
      "Inspect the Eldritch effect",
      "Confirm the penalty before spending a tool on " + core + ".",
      fullCurse,
    );
  if (id === "upgrader")
    return s.upgradable
      ? advice(
          "Upgrade " + core,
          "Raise the selected roll on " + host + " by one rarity tier.",
        )
      : advice(
          "Hold the Upgrader",
          "Check whether " + core + " can gain another rarity tier.",
        );
  if (id === "duplicator" && s.open)
    return advice(
      "Duplicate " + core,
      "Select that exact augment on " +
        host +
        ". Check that its effect stacks before using the copy.",
    );
  return advice("Find a destination for the copy", needRoom);
}
