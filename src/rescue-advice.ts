import { eid } from "./context.ts";
import { adviseEvent } from "./reward-tools.ts";
import { boots, traitsOf } from "./strategy.ts";
import type { RescueBoard } from "./rescue-read";
import {
  encounterState,
  fmt,
  positive,
  type Card,
  type Encounter,
  type RescueCall,
  type RescueInput,
} from "./encounter-state.ts";
import { vendorAdvice } from "./vendor-advice.ts";

function pogo(e: Encounter): RescueCall {
  const cards = new Map(e.board.choices.map((o) => [o.name, o.effect]));
  if (
    cards.size !== 3 ||
    cards.get("Random Augment") !== "Random augment and rarity" ||
    cards.get("Augment Upgrader") !== "+1 rarity" ||
    cards.get("2 Augment Cleansers") !== "2 Eldritch cleanses"
  )
    return e.review;
  const clean = e.target("cleanse");
  if (clean && !e.check)
    return {
      title: "Take 2 Augment Cleansers",
      pick: "2 Augment Cleansers",
      detail: clean.call + ". " + clean.reason,
    };
  const call = adviseEvent("pogo", {
    socket: e.check,
    hostName: e.gear.find((item) => eid(item) === e.check?.host)?.name,
    prices: {},
    danger: e.lives === 0,
  });
  return {
    pick:
      call.call === "Take 2 Augment Cleansers"
        ? "2 Augment Cleansers"
        : "Augment Upgrader",
    title: call.call,
    detail: call.reason,
  };
}

function fortuna(e: Encounter): RescueCall {
  const safe = e.card("safe"),
    chest = e.card("random_gold");
  if (!safe || !chest || !positive(safe.gold) || e.board.choices.length !== 2)
    return e.review;
  // The bounds of a random reward do not establish its distribution.
  const guarantee = fmt(safe.gold) + " gold";
  if (
    e.boss ||
    e.frontline ||
    e.lives == null ||
    e.lives < 2 ||
    e.gold == null ||
    e.gold < safe.gold
  )
    return {
      pick: safe.name,
      title: "Take " + guarantee,
      detail:
        "Keep the guaranteed payout for your next purchase. The chest can pay less.",
    };
  return {
    pick: chest.name,
    title: chest.name,
    detail:
      chest.effect +
      ". You have spare lives and a gold buffer. Take the guaranteed " +
      guarantee +
      " if you need it now.",
  };
}

function splashy(e: Encounter, plunge: Card, splash: Card): Card | undefined {
  // Only use the printed attributes on this visit. A large increase in the
  // wrong stat can cost both survivability and damage.
  const attr = e.input.attribute;
  const spell = e.priorities.includes("spell"),
    attacks = e.priorities.includes("onHit") || e.priorities.includes("speed");
  const defensive = e.frontline || e.lives === 0;
  const valuable = (a?: string) =>
    a === "Strength"
      ? defensive || attr === a
      : a === "Agility"
        ? attacks || attr === a
        : a === "Intelligence"
          ? spell || attr === a
          : false;
  const good = (c: Card) =>
    valuable(c.gain) &&
    !valuable(c.loss) &&
    !(
      c.loss === "Strength" &&
      (c === plunge || e.boss || e.lives == null || e.lives < 2)
    );
  if (good(plunge)) return plunge;
  if (good(splash)) return splash;
}

function augmentReward(e: Encounter): RescueCall {
  const {
    board,
    room,
    full,
    review,
    boss,
    task,
    frontline,
    gear,
    lives,
    gold,
  } = e;
  const { npc, choices } = board;
  if (choices.length !== (npc === "Bashy" ? 2 : 3)) return review;
  const bounty = choices.find((c) => c.name === "Take the Gold");
  const value = bounty && /^\+([1-9]\d{0,3}) gold$/.exec(bounty.effect);
  const unread = !!bounty && e.tentative && !value;
  if (
    !bounty ||
    (!value && !unread) ||
    (value && bounty.gold != null && bounty.gold !== Number(value[1]))
  )
    return review;
  const money = unread ? "the gold" : bounty.effect;
  function cash(reason: string): RescueCall {
    const balance =
      gold == null || unread ? undefined : gold + Number.parseInt(money, 10);
    const after =
      balance !== undefined && Number.isSafeInteger(balance)
        ? " That would leave " + fmt(balance) + " gold."
        : "";
    return {
      title: "Take the Gold",
      pick: "Take the Gold",
      detail: (unread ? "" : money + ". ") + reason + after,
    };
  }
  function take(c: Card, reason: string): RescueCall {
    if (full) return cash("Your equipped sockets are full.");
    return {
      pick: c.name,
      title: (room ? "Take " : "Check ") + c.name,
      detail:
        c.effect +
        ". " +
        reason +
        (room
          ? ""
          : " Check for a free socket first. Otherwise take " + money + "."),
    };
  }

  if (npc === "Tubby") {
    const grow = choices.find((c) => c.name === "Grow Augment"),
      shrink = choices.find((c) => c.name === "Shrink Augment");
    if (
      !grow ||
      !shrink ||
      !/^\+[1-9]\d?% max HP \/ -[1-9]\d{0,2} movement speed$/.test(
        grow.effect,
      ) ||
      !/^\+[1-9]\d{0,2} movement speed \/ -[1-9]\d?% max HP$/.test(
        shrink.effect,
      )
    )
      return review;
    if (
      !frontline &&
      !boss &&
      task === "wave" &&
      lives != null &&
      lives >= 2 &&
      !gear.some((item) => boots.has(item.name))
    )
      return take(
        shrink,
        "The speed helps you reach waves. Keep Grow if the HP cost is risky.",
      );
    return take(
      grow,
      lives === 0
        ? "No spare lives. Protect your HP and leave space to dodge."
        : frontline
          ? "Extra HP helps you hold the front line."
          : boss
            ? "Favor HP for the boss if you can still dodge."
            : "Keep a health buffer if you can handle the slower movement.",
    );
  }

  const damage = task === "boss" || task === "damage";
  if (npc === "Zappy") {
    const defense = e.card("magic_resistance"),
      spell = e.card("spell_amp");
    if (!defense || !spell) return review;
    const covered = gear.some((item) => traitsOf(item).includes("barrier"));
    return !frontline &&
      covered &&
      lives != null &&
      lives >= 1 &&
      damage &&
      e.priorities.includes("spell")
      ? take(
          spell,
          "You already have defensive gear. Boost spell damage for the team.",
        )
      : take(defense, "Reduce incoming magic damage through the next fight.");
  }
  if (npc === "Keeno") {
    const cd = e.card("cooldown_reduction"),
      area = e.card("aoe_bonus");
    if (!cd || !area) return review;
    if (task === "wave" && !boss && e.priorities.includes("control"))
      return take(
        area,
        "Catch more of the wave if your spells can afford the longer cooldown.",
      );
    if (
      e.priorities.includes("cycle") ||
      e.priorities.includes("spell") ||
      e.priorities.includes("heal")
    )
      return take(
        cd,
        "Cast more often if your key spell still reaches its targets.",
      );
    return cash("Neither trade is a clear upgrade for your main attacks.");
  }
  if (npc === "Bashy") {
    const cannon = e.card("glass_cannon");
    if (!cannon) return review;
    return !frontline && damage && lives != null && lives >= 2 && room
      ? take(
          cannon,
          "You can help close the damage gap with spare lives. Play out of reach.",
        )
      : cash(
          "Avoid taking extra damage without spare lives, a free socket and a clear damage need.",
        );
  }
  if (npc === "Splashy") {
    const big = e.card("plunge"),
      small = e.card("splash");
    const stat = (s?: string) =>
      !!s && ["Agility", "Intelligence", "Strength"].includes(s);
    if (
      !big ||
      !small ||
      [big, small].some(
        (c) => !stat(c.gain) || !stat(c.loss) || c.gain === c.loss,
      )
    )
      return review;
    const trade = splashy(e, big, small);
    if (!trade)
      return cash("Both trades risk a useful stat or miss your build.");
    return take(
      trade,
      "Keep the " +
        trade.gain +
        " gain if the " +
        trade.loss +
        " cost is manageable.",
    );
  }
  return review;
}

// Every panel gets an answer. When some of it could not be confirmed, name the
// likely choice and what to check. `pick` stays reserved for verified boards.
function likely(e: Encounter, call = decide(e)): RescueCall {
  const safe =
    e.card("leave") ??
    e.card("no_egg") ??
    e.card("turn_in_egg") ??
    e.card("safe") ??
    e.card("collect") ??
    e.card("gold") ??
    e.board.choices.find((c) => c.name === "Take the Gold");
  const fallback = call === e.review;
  if (fallback && !safe)
    return {
      title: "Likely: Pass on " + (e.board.choices[0]?.name ?? "this offer"),
      detail:
        "Part of this panel was unreadable, and no free option was visible. Read the whole panel before you commit.",
    };
  const lean = fallback ? safe!.name : call.pick;
  const title =
    fallback || (lean && call.title.startsWith("Check ")) ? lean! : call.title;
  return {
    title: "Likely: " + title,
    lean,
    detail:
      (e.board.unsure?.length
        ? "Part of this panel was unreadable. Check " +
          e.board.unsure.join(", ") +
          ". "
        : "AEGIS can’t compare this offer. ") +
      (fallback ? "This is the option that costs you nothing." : call.detail),
  };
}

export function rescueAdvice(
  board: RescueBoard,
  input: RescueInput,
): RescueCall {
  const e = encounterState(board, input);
  const keys = board.choices.map((c) => c.key ?? c.name);
  if (
    !board.reliable ||
    !keys.length ||
    new Set(keys).size !== keys.length ||
    new Set(board.choices.map((c) => c.name)).size !== keys.length ||
    board.choices.some((c) => !c.name?.trim() || !c.effect?.trim())
  )
    return !board.reliable && board.unsure?.length && board.choices.length
      ? likely(e)
      : e.review;
  const call = decide(e);
  return call === e.review ? likely(e, call) : call;
}

function decide(e: Encounter): RescueCall {
  const { board, input } = e;
  switch (board.npc) {
    case "Crumpy": {
      const trade = e.card("trade_souvenir"),
        random = e.card("random_souvenir");
      if (trade) {
        if (
          !trade.from ||
          !trade.to ||
          trade.from !== input.opener?.name ||
          !e.card("leave")
        )
          return e.review;
        return e.pass(
          "Trading for " +
            trade.to +
            " would remove " +
            trade.from +
            " and disrupt your opening build.",
          "Keep " + trade.from,
        );
      }
      if (!random || random.effect !== "Outcome unknown") return e.review;
      if (input.opener && e.card("leave"))
        return e.pass(
          "Protect " +
            input.opener.name +
            ". Only roll if it adds a souvenir without replacing your opener.",
        );
      return {
        title: "Check the random souvenir",
        detail:
          "Accept only if it adds a free souvenir without removing one or imposing a penalty.",
      };
    }
    case "Pogo":
      return board.choices.length === 3 ? pogo(e) : e.review;
    case "Fortuna":
      return fortuna(e);
    case "Tubby":
    case "Zappy":
    case "Keeno":
    case "Bashy":
    case "Splashy":
      return augmentReward(e);
    default:
      return vendorAdvice(e);
  }
}
