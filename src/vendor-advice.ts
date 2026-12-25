import { eid } from "./context.ts";
import { boots, heroTargets, isInventoryOnly } from "./strategy.ts";
import {
  fmt,
  positive,
  type Card,
  type Encounter,
  type RescueCall,
} from "./encounter-state.ts";
import type { Entry } from "./reference";
import type { SocketItem } from "./sockets";

function hasItem(e: Encounter, key: string) {
  return (
    e.input.carried?.includes("midway/item/" + key) ||
    [...e.input.gear, ...(e.input.backpack ?? [])].some((i) => i.key === key)
  );
}

const choose = (card: Card, detail: string, title = card.name): RescueCall => ({
  title,
  detail,
  pick: card.name,
});

// A price and the balance must belong to this visit. A covered price in a
// selection popup is never a zero quote.
function costCheck(e: Encounter, card: Card): RescueCall | undefined {
  if (e.tentative && !positive(card.price))
    return e.lives === 0
      ? e.pass(
          "At zero extra lives, cover the next fight before paying for " +
            card.name +
            ".",
          "Keep gold for survival",
        )
      : undefined;
  if (!positive(card.price))
    return {
      title: "Check the price",
      detail: "Confirm the price of " + card.name + " before committing.",
    };
  if (e.gold == null)
    return {
      title: "Check your gold",
      detail:
        card.name +
        " costs " +
        fmt(card.price) +
        " gold. Confirm your balance.",
    };
  if (card.price > e.gold)
    return e.pass(
      "You need " +
        fmt(card.price - e.gold) +
        " more gold for " +
        card.name +
        ".",
      "Save your gold",
    );
  if (e.lives === 0)
    return e.pass(
      "At zero extra lives, cover the next fight before spending " +
        fmt(card.price) +
        " gold.",
      "Keep gold for survival",
    );
}
function buy(
  e: Encounter,
  card: Card,
  reason: string,
  title = "Buy " + card.name,
): RescueCall {
  const blocked = costCheck(e, card);
  if (blocked) return blocked;
  if (!positive(card.price))
    return choose(card, "Check that you can afford it. " + reason, title);
  return choose(
    card,
    fmt(card.price!) +
      " gold leaves " +
      fmt(e.gold! - card.price!) +
      ". " +
      reason,
    title,
  );
}

function egg(e: Encounter): RescueCall {
  const take = e.card("take_egg"),
    bank = e.card("turn_in_egg"),
    risk = e.card("double_or_nothing"),
    lost = e.card("no_egg");
  if (bank && positive(bank.gold) && !take && !lost) {
    const now = fmt(bank.gold) + " gold per teammate now.";
    if (risk && !positive(risk.gold)) return e.review;
    return choose(
      bank,
      now +
        (risk
          ? " Holding for " +
            fmt(risk.gold!) +
            " risks the whole payout if you die."
          : " Secure the party reward."),
    );
  }
  if (lost && !bank && !take && !risk)
    return choose(
      lost,
      "Eggmund has no reward without an intact egg.",
      "Leave",
    );
  if (!take || !positive(take.gold) || bank || lost || risk || !e.card("leave"))
    return e.review;
  if (hasItem(e, "dark_carnival_fragile_egg"))
    return {
      title: "Keep the egg safe",
      detail:
        "You already carry the Fragile Egg. Avoid death and return after the next boss.",
    };
  if (e.frontline || e.lives === 0 || e.boss)
    return e.pass(
      "The egg reduces healing by 25% and breaks on any death. Keep your sustain.",
      "Pass on the egg",
    );
  if ((e.input.carried?.length ?? 0) >= 9)
    return e.pass("You have no verified room to carry the Fragile Egg.");
  return choose(
    take,
    "Return it after the next boss for " +
      fmt(take.gold) +
      " gold each. Healing drops 25%. Any death breaks it, even with a revive.",
  );
}

function asmodeal(e: Encounter): RescueCall {
  const money = e.card("trade_gold"),
    discount = e.card("trade_shop_discount"),
    limit = e.card("trade_unwavering_condition");
  if (
    !e.card("leave") ||
    ![money, discount, limit].some(Boolean) ||
    (money && !positive(money.gold))
  )
    return e.review;
  // A revive cannot restore sacrificed capacity. Only consider the discount
  // with a confirmed socket, a long buying window and spare lives.
  if (
    discount &&
    e.input.context.stage === "wave" &&
    !e.frontline &&
    e.lives != null &&
    e.lives >= 2 &&
    e.room &&
    !e.priorities.some((t) => ["mana", "spell", "heal"].includes(t)) &&
    !e.priorities.includes("cycle")
  )
    return choose(
      discount,
      "Only for several more shops. Save 10% on purchases at the cost of one permanent life slot and 15% max mana.",
      "Consider Hexed Bargain",
    );
  const offer = money
    ? fmt(money.gold!) + " gold cannot restore the lost slot."
    : limit
      ? "Unwavering Condition also caps max HP."
      : "Hexed Bargain also reduces your mana pool.";
  return e.pass(
    "This costs one permanent life slot. " + offer,
    "Keep your life slot",
  );
}

function rubick(e: Encounter): RescueCall {
  const tome = e.card("tome"),
    scroll = e.card("scroll"),
    trade = e.card("give_item");
  const hasTome = hasItem(e, "dark_carnival_tome_of_aghanim");
  const preserve = hasTome ? " Keep the Tome unused for the hidden boss." : "";
  if (e.board.selecting || (trade && !tome && !scroll))
    return {
      title: "Protect your core augments",
      detail:
        "Offer only a spare roll after checking Rubick’s payout." + preserve,
    };
  if (!tome && !scroll) return e.review;
  if ((tome && !positive(tome.price)) || (scroll && !positive(scroll.price)))
    return e.review;
  if (e.input.carried && e.input.carried.length >= 9)
    return e.pass("Check inventory room before buying." + preserve);
  const shard = hasItem(e, "dark_carnival_scroll_of_aghanim");
  if (
    tome &&
    !hasTome &&
    (e.gold == null || tome.price! <= e.gold || !scroll || shard)
  )
    return buy(
      e,
      tome,
      "Keep the Tome unused if your team wants the hidden boss. Otherwise the Scepter upgrade lasts three stages.",
      "Consider the Tome",
    );
  if (scroll && !shard)
    return buy(
      e,
      scroll,
      "Use the Shard upgrade for three stages." + preserve,
      "Buy the Scroll",
    );
  return e.pass("You already carry the offered upgrade." + preserve);
}

function doozy(e: Encounter): RescueCall {
  const charge = e.card("item_extra_charge"),
    amp = e.card("universal_amplifier");
  if (
    !charge ||
    !amp ||
    (!e.tentative && (!positive(charge.price) || !positive(amp.price)))
  )
    return e.review;
  // An unread quote stays unread. It only limits what can be ruled out.
  const affordable = (c: Card) =>
    c.price == null || e.gold == null || c.price <= e.gold;
  const cheapest =
    (charge.price ?? Infinity) < (amp.price ?? Infinity) ? charge : amp;
  const blocked = costCheck(e, cheapest);
  if (blocked) return blocked;
  if (e.full)
    return e.pass(
      "Your equipped sockets are full. Save your gold for the boss.",
    );
  const checked = e.check,
    host = e.gear.find((g) => eid(g) === checked?.host);
  const manual = checked && host && e.space(checked.host) ? checked : undefined;
  // Prefer the existing placement planner. It verifies effect identity, curse
  // status and the exact open socket, including past HUD observations.
  const stacked = e.target("amplify");
  const plan =
    stacked?.host && e.space(stacked.host) && (stacked.useful ?? 0) >= 2
      ? stacked
      : undefined;
  const canBoost = manual && manual.useful > 0 && manual.curse === "none";
  const hostName = plan?.name ?? (canBoost ? host?.name : undefined);
  const count = plan?.useful ?? manual?.useful ?? 0;
  if (
    manual?.charge &&
    host &&
    (!hostName || count < 2 || !affordable(amp)) &&
    affordable(charge)
  )
    return buy(
      e,
      charge,
      "Get a second activation on " + host.name + " for the next fight.",
    );
  if (hostName && count > 0)
    return buy(
      e,
      amp,
      "Boost " +
        count +
        " verified " +
        (count === 1 ? "roll" : "rolls") +
        " on " +
        hostName +
        ". Check the Amplifier tier.",
    );
  const inspect = e.input.targets?.find(
    (t) =>
      t.action === "amplify" &&
      t.state === "check" &&
      t.host &&
      e.space(t.host) &&
      e.rows.some(
        (r) => r.host === t.host && r.slot === t.slot && r.name === t.name,
      ),
  );
  if (inspect && affordable(amp))
    return {
      title: "Check " + inspect.name + " first",
      detail:
        (amp.price ? fmt(amp.price) + " gold for the Amplifier. " : "") +
        inspect.reason,
    };
  return e.pass(
    "Check for an open socket with stacked, clean rolls or a confirmed charge-compatible active before paying.",
    "Hold your gold",
  );
}

// Personal equipment, boots, escape tools and core defenses are never
// volunteered as temporary loans or as scrap.
function replaceable(e: Encounter, item: Entry) {
  return (
    !isInventoryOnly(item) &&
    !heroTargets(e.input.hero).includes(item.name) &&
    !boots.has(item.name) &&
    ![
      "Eul's Scepter of Divinity",
      "Wind Waker",
      "Mage Slayer",
      "Pipe of Insight",
      "Black King Bar",
      "Guardian Greaves",
    ].includes(item.name)
  );
}
function disposable(item: Entry) {
  return [
    "Shawl",
    "Bracer",
    "Wraith Band",
    "Null Talisman",
    "Headdress",
    "Band of Elvenskin",
    "Gloves of Haste",
    "Orb of Blight",
  ].includes(item.name);
}
function core(e: Encounter, row: SocketItem) {
  const { opener } = e.input;
  return (row.bindings ?? []).some((b) => {
    const title = b.effect.split("·")[0].trim();
    return (
      b.curse === "none" &&
      !!opener &&
      (title === opener.name ||
        (title.length >= 5 && opener.description?.includes(title)))
    );
  });
}
function clean(row: SocketItem) {
  return (
    row.curse === "none" &&
    !row.redRims?.length &&
    !row.colors?.includes("red") &&
    row.bindings?.length === row.occupied &&
    row.bindings.every(
      (b) => b.curse === "none" && !b.effect.startsWith("Augment Amplifier"),
    )
  );
}

function recycle(e: Encounter): RescueCall {
  const scrap = e.card("scrap");
  if (!scrap) return e.review;
  const { hovered, hoveredEffect } = e.board;
  const backpack =
    e.input.backpack?.filter((b) => b.kind === "item" && replaceable(e, b)) ??
    [];
  const named = backpack.filter(
    (b) => b.name.toUpperCase() === hovered?.toUpperCase(),
  );
  const spare =
    named.length === 1 &&
    hoveredEffect &&
    !e.gear.some((g) => g.name === named[0].name)
      ? named[0]
      : undefined;
  if (spare && e.room && disposable(spare) && hoveredEffect)
    return {
      title: "Check " + spare.name + " for scrap",
      detail:
        "Scrapping destroys " +
        spare.name +
        " to recover " +
        hoveredEffect +
        ". Confirm its destination first.",
    };
  const destination = e.rows.find((r) => e.space(r.host));
  if (!destination)
    return e.pass(
      "Scrapping destroys the item. Verify room for recovered augments before committing.",
      "Keep your gear",
    );
  if (hovered && !spare)
    return {
      title: "Check " + hovered,
      detail:
        "Scrapping destroys this item. Verify a replacement and room for all its augments.",
    };
  const candidate = backpack.find(disposable);
  if (candidate)
    return {
      title: "Inspect " + candidate.name,
      detail:
        "If this spare holds a useful roll, recover it for " +
        destination.name +
        ". Scrapping destroys " +
        candidate.name +
        ".",
    };
  const item = e.rows.find(
    (r) =>
      r.host !== destination.host &&
      r.occupied === 1 &&
      core(e, r) &&
      clean(r) &&
      e.gear.some(
        (i) => eid(i) === r.host && disposable(i) && replaceable(e, i),
      ),
  );
  if (item && e.lives !== 0 && !e.frontline)
    return {
      title: "Inspect " + item.name,
      detail:
        "Only scrap once you can replace " +
        item.name +
        ". Its augment can move to " +
        destination.name +
        " but the item is lost.",
    };
  return e.pass(
    "Scrapping destroys the item. Keep equipped gear until you have a spare carrying a useful roll.",
    "Keep your gear",
  );
}

function itemOffer(e: Encounter): RescueCall {
  const { npc } = e.board;
  const collect = e.card("collect");
  if (npc === "Shifty" && collect)
    return choose(
      collect,
      "Retrieve your item and verify its new augments before buying any more.",
    );
  const action = e.card(
    npc === "Shifty" ? "fill" : npc === "Ditto" ? "duplicate" : "reroll",
  );
  if (!action) {
    if (e.card("leave") && npc === "Shifty")
      return e.pass("There is no item ready to collect.");
    return e.review;
  }
  const blocked = costCheck(e, action);
  if (blocked) return blocked;
  const held = e.check,
    checked = e.gear.find((g) => eid(g) === held?.host);
  const inspected =
    held &&
    checked &&
    (!e.board.hovered ||
      checked.name.toUpperCase() === e.board.hovered.toUpperCase())
      ? held
      : undefined;
  const rows = e.rows.filter(
    (r) =>
      !e.board.hovered ||
      r.name.toUpperCase() === e.board.hovered.toUpperCase(),
  );
  if (npc === "Ditto") {
    const single = rows.find(
      (r) => r.occupied === 1 && e.space(r.host) && clean(r) && core(e, r),
    );
    const manual =
      inspected &&
      inspected.curse === "none" &&
      inspected.useful > 0 &&
      inspected.useful === inspected.total &&
      e.space(inspected.host);
    const host = manual ? checked?.name : single?.name;
    if (host)
      return buy(
        e,
        action,
        "Every roll on " +
          host +
          " is useful. Ditto copies one at random. Confirm it stacks.",
        "Duplicate on " + host,
      );
    return e.pass(
      "Ditto copies a random augment on one item. Isolate a clean core roll with a spare socket first.",
      "Skip the random copy",
    );
  }
  if (npc === "Shifty") {
    if (e.boss || e.frontline)
      return e.pass(
        "You would lose the item for two stages. Keep your defenses for the next fight.",
        "Keep your gear",
      );
    const spare = rows.find(
      (r) =>
        r.occupied === 0 &&
        r.empty >= 2 &&
        e.space(r.host) &&
        e.gear.some(
          (item) =>
            eid(item) === r.host && replaceable(e, item) && disposable(item),
        ),
    );
    if (spare)
      return buy(
        e,
        action,
        "Fill " +
          spare.empty +
          " empty sockets only if you can fight for two stages without " +
          spare.name +
          ".",
        "Consider lending " + spare.name,
      );
    return e.pass(
      "Shifty keeps the item for two stages. Only lend a spare with several empty sockets.",
      "Keep your gear",
    );
  }
  // A missing binding is never evidence that a roll has no value. Smitty
  // can only be recommended for rolls explicitly marked expendable.
  if (
    inspected &&
    checked &&
    inspected.total >= 2 &&
    !inspected.useful &&
    !inspected.core.trim() &&
    inspected.curse === "none" &&
    !rows.some((r) => r.host === inspected.host && core(e, r))
  )
    return buy(
      e,
      action,
      "All rolls switch to one random ability or souvenir. Rarities stay the same.",
      "Consider tuning " + checked.name,
    );
  return e.pass(
    "Tuning changes every roll on the item. Only risk a stack you have checked and can replace.",
    "Protect useful rolls",
  );
}

export function vendorAdvice(e: Encounter): RescueCall {
  switch (e.board.npc) {
    case "Eggmund":
      return egg(e);
    case "Asmodeal":
      return asmodeal(e);
    case "Rubick":
      return rubick(e);
    case "Doozy":
      return doozy(e);
    case "Recycleseus":
      return recycle(e);
    case "Shifty":
    case "Smitty":
    case "Ditto":
      return itemOffer(e);
    default:
      return e.review;
  }
}
