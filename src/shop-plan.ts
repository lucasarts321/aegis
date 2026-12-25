import type { Entry } from "./reference";
import type { Ranked, plan } from "./shop";
import { engineTotal } from "./engine.ts";
import type { HudRead, Loose } from "./hud";
import type { SocketItem } from "./sockets";
import { eid, slots, type RunContext } from "./context.ts";
import { isInventoryOnly } from "./strategy.ts";
import { fullRecipes } from "./recipes.ts";

// Turns the planner's result into one ordered plan for the whole shop. Every
// number comes from the plan, the shop reading or the HUD. Nothing is guessed.
export type PlanStep = {
  kind: "pin" | "buy" | "life" | "reroll";
  name: string;
  cost?: number;
  effect?: string;
  /** Where the augment goes. */
  socket?: string;
  note?: string;
  entry?: Entry;
};
export type ShopPlan = {
  headline: string;
  doubt?: string;
  steps: PlanStep[];
  spend: number;
  remaining: number;
  /** What the leftover gold is for, or why to stop spending. */
  bank?: string;
  missed: string[];
  hunt: string[];
  build: string[];
  /** Cards on this shop that couldn’t be read in full, one line each. */
  unread?: string[];
  /** Set whenever the reroll price was read, also when the advice is to wait. */
  reroll?: { free: boolean; cost: number; use: boolean; text: string };
};
type Result = ReturnType<typeof plan>;
type Input = {
  result: Result;
  gold: number;
  lives?: number;
  context: RunContext;
  owned: Entry[];
  positions?: Record<string, string>;
  inventory: SocketItem[];
  hud?: HudRead;
  opener?: string;
  /** Set when some cards on the shop could not be read. */
  unsure?: string;
  /** Lines from the shop reader about cards it only read in part. */
  unread?: string[];
};

const lifeKey = "dark_carnival_life_pickup";
const money = (n: number) => n.toLocaleString("en-US");
// Most augments cost about this much. Below it, a new shop has little to offer.
const augment = 495;

export function stepName(r: Ranked) {
  const n = r.quantity ?? 1;
  return r.entry.key === lifeKey && n > 1 ? n + " extra lives" : r.entry.name;
}
const sentence = (text: string) => {
  const s = text.trim();
  return !s || /[.!?]$/.test(s) ? s : s + ".";
};
// Prefer reasons tied to this run over general facts about the item.
function why(r: Ranked, opener: string | undefined, most: number) {
  const specific = (t: string) =>
    /^(?:Builds into|Finish|Build toward|Combines|Stacks|Includes the)|keeps .* open|zero|revive/i.test(
      t,
    )
      ? 2
      : opener && t.includes(opener)
        ? 1
        : 0;
  const text = r.reasons
    .filter(
      (t) =>
        t &&
        t !== r.effect &&
        !/^(?:Budget |Check the full roll|Preserve your budget)/.test(t) &&
        !/^Check .* for a compatible socket/.test(t) &&
        !(r.effect && t === "Carries " + r.effect + "."),
    )
    .map((t) =>
      sentence(
        r.effect ? t.replace(r.effect + ". ", "").replace(r.effect, "") : t,
      ),
    )
    .filter((t) => t.length > 1);
  return [...new Set(text)]
    .map((t, i) => ({ t, i }))
    .sort((a, b) => specific(b.t) - specific(a.t) || a.i - b.i)
    .slice(0, most)
    .map((x) => x.t)
    .join(" ");
}

const tierOrder = ["green", "blue", "purple"];
// What the gold left after the planned buys is for, if anything. The plan and
// the reminders both ask here, so they can't send the same gold two ways.
function savings(result: Result) {
  const { route, target, ranked, remaining } = result;
  const pin = route?.pin;
  const name = route?.reserve?.name ?? target?.entry.name;
  const cost =
    pin && pin.name === name
      ? pin.cost
      : ranked.find((r) => r.entry.name === name)?.cost;
  // A tenth of the price is not a savings plan.
  return {
    name,
    cost,
    within: (left = remaining) => !!cost && left * 4 >= cost,
  };
}

// Basic items sold without an augment come with an empty socket. A finished
// item can hide the augments of its parts, so it is never suggested. When
// every socket is taken, a planned buy or a cheap extra gives an augment room.
function newHost(result: Result, spare: number) {
  const fits = (r: Ranked) =>
    r.entry.kind === "item" &&
    r.entry.key !== lifeKey &&
    !r.effect &&
    !(r.entry.key in fullRecipes) &&
    !!r.cost &&
    !isInventoryOnly(r.entry);
  return (
    result.picks.find(fits) ??
    result.ranked
      .filter((r) => fits(r) && r.cost! <= spare)
      .sort((a, b) => a.cost! - b.cost!)[0]
  );
}
function room(n: number, rows: SocketItem[], result?: Result, fee = 0) {
  const later =
    "et a cheap item with an empty socket for " + (n > 1 ? "them" : "it");
  if (!result) return "G" + later + " when you have gold to spare.";
  // Without a planned buy, or with a goal or pin to pay for, the gold is taken.
  const goal = savings(result);
  const pin = result.route?.pin;
  const held =
    !result.picks.length ||
    !!pin ||
    (!!goal.name && (goal.cost == null || goal.within()));
  const host = newHost(
    result,
    held || Math.max(rows.length, result.equipped ?? 0) >= 6
      ? 0
      : result.remaining - fee,
  );
  if (host)
    return (
      host.entry.name +
      " (" +
      money(host.cost!) +
      ") should come with an open one."
    );
  const saving = pin?.name ?? goal.name;
  return held && saving
    ? "Save for " + saving + " first, then g" + later + "."
    : "G" + later + " when you have gold to spare.";
}
function looseNote(
  kind: Loose,
  n: number,
  rows: SocketItem[],
  result?: Result,
  opener?: string,
  fee = 0,
) {
  const many = n > 1;
  if (kind === "Augment Upgrader") {
    const best = rows
      .flatMap((r) =>
        r.bindings
          .filter(
            (b) =>
              b.curse === "none" && tierOrder.includes(r.colors[b.index] ?? ""),
          )
          .map((b) => ({ r, b })),
      )
      .sort(
        (a, b) =>
          Number(!!opener && b.b.effect.startsWith(opener)) -
          Number(!!opener && a.b.effect.startsWith(opener)),
      )[0];
    return best
      ? "Try " +
          (many ? "one" : "it") +
          " on " +
          best.b.effect.split(" · ")[0] +
          " in " +
          best.r.name +
          "."
      : many
        ? "Use them on the augments that matter most to your build."
        : "Use it on the augment that matters most to your build.";
  }
  if (kind === "Augment Cleanser") {
    const target = result?.targets.find((t) => t.action === "cleanse");
    return target?.state === "ready"
      ? target.call + "."
      : many
        ? "Use them on normal augments with a red penalty, never on fully Eldritch ones."
        : "Use it on a normal augment with a red penalty, never on a fully Eldritch one.";
  }
  const spot = [...rows]
    .filter((r) => r.empty > 0)
    .sort((a, b) => b.colors.length - a.colors.length || a.slot - b.slot)[0];
  if (spot)
    return (
      (many
        ? "Hover each one to check its effect, then try the best in "
        : "Hover it to check the effect, then try ") +
      spot.name +
      ", which has " +
      (spot.empty > 1 ? spot.empty + " open sockets." : "an open socket.")
    );
  // Never call every socket full while some items were not read.
  const unseen = result?.unseen ?? [];
  if (rows.length && unseen.length)
    return (
      "No open socket seen yet. Check " +
      (unseen.length > 1
        ? unseen.slice(0, -1).join(", ") + " and " + unseen.at(-1)
        : unseen[0]) +
      "."
    );
  return rows.length
    ? "All your sockets are full. " + room(n, rows, result, fee)
    : many
      ? "Equip them if your items have open sockets."
      : "Equip it if one of your items has an open socket.";
}
const looseCount = (hud?: HudRead) =>
  (hud?.loose ?? []).reduce(
    (m, k) => m.set(k, (m.get(k) ?? 0) + 1),
    new Map<Loose, number>(),
  );
const looseName = (kind: Loose, n: number) => kind + (n > 1 ? "s" : "");

/** One reminder for each kind of loose augment, in shops and in fights. */
export function looseReminders(input: {
  hud?: HudRead;
  inventory: SocketItem[];
  result?: Result;
  opener?: string;
}): { name: string; text: string }[] {
  return [...looseCount(input.hud)].map(([kind, n]) => ({
    name:
      (kind === "augment" ? "Place your " : "Use your ") +
      (n > 1 ? n + " " : "") +
      looseName(kind, n),
    text: looseNote(
      kind,
      n,
      input.inventory,
      input.result,
      input.opener,
      input.hud?.reroll?.cost,
    ),
  }));
}

/** The build the first souvenir asks for. It stays the same on every screen. */
export function buildDirection(result: Result, opener?: string) {
  if (!opener) return;
  const names = [
    ...new Set((result.intel?.chase ?? []).map((r) => r.label.split(" · ")[0])),
  ].slice(0, 3);
  const last = names.pop();
  const text = last
    ? "Chase " +
      (names.length ? names.join(", ") + " and " : "") +
      last +
      " augments."
    : result.route?.focus;
  return text ? { name: opener, text } : undefined;
}

export function shopPlan(input: Input): ShopPlan {
  const { result, gold, context, hud, opener } = input;
  const { picks, target, route } = result;
  const final = context.stage === "final";
  const bossNear =
    context.stage === "boss" || context.stage === "approach" || final;
  const { active, backpack } = slots(input.owned, input.positions);
  const consumed = new Set(result.consumed ?? []);
  const rows = input.inventory.filter(
    (r) => !consumed.has(r.host.split("/").at(-1)!),
  );
  const steps: PlanStep[] = [];
  const pin = route?.pin;
  if (pin)
    steps.push({
      kind: "pin",
      // The part is the goal. The card around it can be far out of reach.
      name: "Pin " + pin.name,
      effect: pin.effect,
      note:
        money(pin.shortfall || pin.afterBuys) +
        " short" +
        (pin.shortfall ? "" : " after these buys") +
        (pin.parent
          ? ". Pin the " +
            pin.parent +
            " card it is on, before you buy or reroll. You only need this part."
          : ". Pin it before you buy or reroll."),
    });
  picks.forEach((r, i) => {
    const heart = r.entry.key === lifeKey;
    const part = route?.goals.find((g) => g.need.includes(r.entry.name));
    const reason = why(r, opener, i ? 1 : 2);
    steps.push({
      kind: heart ? "life" : "buy",
      name: stepName(r),
      cost: r.cost! * (r.quantity ?? 1),
      ...(r.effect ? { effect: r.effect } : {}),
      ...(r.socket
        ? {
            socket:
              r.socket.name +
              (r.socket.index !== undefined
                ? ", socket " + (r.socket.index + 1)
                : r.socket.open
                  ? ", which has space"
                  : ", if it has an open socket") +
              (r.socket.check ? " (check it first)" : ""),
          }
        : {}),
      note: [
        reason,
        heart && (r.quantity ?? 1) > 1
          ? money(r.cost!) + " each. Recheck the price after each one."
          : "",
        !heart && !reason ? "Check the roll’s numbers on the card." : "",
        heart && !reason ? "Spare gold into one more life." : "",
        r.park
          ? "Keep it in your backpack until you finish " + r.park + "."
          : part && !reason.includes(part.name)
            ? "Goes into " + part.name + "."
            : "",
      ]
        .filter(Boolean)
        .join(" "),
      entry: r.entry,
    });
  });
  const spend = gold - result.remaining;
  let remaining = result.remaining;

  // A free reroll stays available in later shops until it is used. A paid one
  // has to leave enough gold to act on what it reveals.
  const reroll = hud?.reroll;
  const reserve = route?.reserve;
  const saving = !final && (!!target || !!reserve);
  const noLife =
    input.lives === 0 &&
    !result.livesWait &&
    !picks.some((p) => p.entry.key === lifeKey);
  let bank = "";
  let use = false;
  if (reroll && input.unsure) {
    if (remaining >= Math.max(reroll.cost, augment))
      bank = "Look at the covered cards before you reroll.";
  } else if (reroll) {
    // Lives are on sale in every shop. With one in reserve and no boss next,
    // look at the new offers before spending on another.
    const heart = picks.find((p) => p.entry.key === lifeKey);
    const wait =
      !!heart &&
      !!input.lives &&
      !bossNear &&
      steps.findIndex((x) => x.kind === "life");
    const later = typeof wait === "number" ? steps[wait] : undefined;
    const left = remaining + (later?.cost ?? 0) - reroll.cost;
    const free = !reroll.cost;
    const near =
      !pin &&
      !!target &&
      target.entry.key !== lifeKey &&
      remaining * 2 >= target.cost!;
    const worth =
      (final || (!noLife && !near)) &&
      (free
        ? left >= (final ? 200 : augment)
        : left >= (final ? augment : 2 * augment) && !saving);
    use = worth;
    if (worth) {
      if (later) steps.splice(steps.indexOf(later), 1);
      const buys = steps.some((x) => x.kind === "buy" || x.kind === "life");
      steps.push({
        kind: "reroll",
        name: free ? "Reroll for free" : "Reroll the shop",
        cost: free ? undefined : reroll.cost,
        note:
          (input.unread?.length ? "Look at the unread cards first. " : "") +
          (buys ? "Buy first, the offers change. " : "") +
          money(left) +
          " gold to spend on what turns up.",
      });
      if (later) steps.push({ ...later, note: "If nothing better turns up." });
      remaining -= reroll.cost;
    } else if (free && !final)
      bank =
        "Hold your free reroll for a shop where you can spend. " +
        (noLife || near
          ? "Your gold already has a job."
          : money(remaining) + " won’t buy much.");
    else if (!free && remaining >= reroll.cost && !final)
      bank = "Skip the " + money(reroll.cost) + " reroll.";
  }
  const rerollText =
    (use ? steps.find((x) => x.kind === "reroll")?.note : bank) ||
    (reroll?.cost
      ? "Skip the " + money(reroll.cost) + " reroll."
      : "Not worth it here. Your gold is spent.");
  const goal = savings(result);
  const want = goal.name,
    wantCost = goal.cost;
  const within = goal.within(remaining);
  const rerolls = steps.some((x) => x.kind === "reroll");
  if (!final && want && wantCost && within)
    bank = [
      (rerolls ? "If nothing good turns up, bank " : "Bank ") +
        money(remaining) +
        " toward " +
        want +
        " (" +
        money(wantCost) +
        ").",
      bank,
    ]
      .filter(Boolean)
      .join(" ");

  const missed = [result.skill, result.lacks].filter((x) => x !== undefined);
  for (const [kind, n] of looseCount(hud))
    missed.push(
      (n > 1 ? n + " unused " : "Unused ") +
        looseName(kind, n) +
        " beside your inventory. " +
        looseNote(kind, n, rows, result, opener, hud?.reroll?.cost),
    );
  const spare = backpack.find((e) => !isInventoryOnly(e));
  if (spare && active.length < 6 && !consumed.has(spare.key))
    missed.push(
      spare.name + " is in your backpack and you have a free slot. Equip it.",
    );
  for (const a of result.alerts) {
    if (a.startsWith("Zero extra lives")) {
      if (result.livesWait)
        missed.push("No extra lives. Items help more until level 8.");
      else if (noLife)
        missed.push("No extra lives, and you’re the frontline. Play safe.");
    } else if (
      /^(?:Magic protection equipped|Check magic resistance)/.test(a)
    ) {
      if (!bossNear || a.startsWith("Magic protection")) continue;
      missed.push(
        "No magic protection item for the boss" +
          (hud?.magicResistance !== undefined
            ? ". You’re at " + hud.magicResistance + "% magic resistance."
            : "."),
      );
    } else if (
      a.startsWith("Eul’s") &&
      picks.some((p) => p.entry.key === "cyclone")
    )
      continue;
    else missed.push(a);
  }

  const bought = new Set(picks.map((p) => p.entry.name));
  const hunt: string[] = [];
  if (!final && route) {
    const open = route.goals.filter(
      (g) =>
        (g.state === "building" || g.state === "target") && !bought.has(g.name),
    );
    open.sort(
      (a, b) => Number(b.state === "building") - Number(a.state === "building"),
    );
    for (const g of open.slice(0, 2)) {
      const need = g.need.filter((n) => !bought.has(n));
      hunt.push(
        g.name +
          (g.state === "building" && need.length && need.length <= 2
            ? " (needs " + need.join(" and ") + ")"
            : ""),
      );
    }
    const room = rows.some((r) => r.empty > 0) || !rows.length;
    const intel = result.intel;
    const rolls =
      room && intel ? intel.chase.slice(0, open.length ? 1 : 2) : [];
    for (const roll of rolls)
      hunt.push(roll.label.replace(" · ", " augments: "));
    const stats = intel?.rolls.find((r) => r.key === "item_stat_bonus");
    if (room && stats && intel!.wins >= 10 && !bought.has("Item Base Stats"))
      if (
        stats.lift !== undefined
          ? stats.lift >= 0.05
          : stats.wins * 4 >= intel!.wins
      )
        hunt.push("Item Base Stats");
  }

  const openSockets = rows.reduce((n, r) => n + r.empty, 0);
  const build = [
    engineTotal(input.inventory, opener) ?? "",
    hud?.armor !== undefined ? hud.armor + " armor" : "",
    hud?.damage !== undefined
      ? hud.damage.toLocaleString("en-US") + " attack damage"
      : "",
    hud?.attackSpeed !== undefined ? hud.attackSpeed + " attack speed" : "",
    hud?.magicResistance !== undefined
      ? hud.magicResistance + "% magic resistance"
      : "",
    rows.length
      ? openSockets + " open " + (openSockets === 1 ? "socket" : "sockets")
      : "",
  ].filter(Boolean);

  const names = steps
    .filter(
      (x) =>
        x.kind === "buy" ||
        (x.kind === "life" && x.note !== "If nothing better turns up."),
    )
    .map((x) => (x.name === "Extra life" ? "an extra life" : x.name));
  const call = names.length
    ? "Buy " +
      (names.length < 3
        ? names.join(" + ")
        : names[0] + " + " + (names.length - 1) + " more")
    : rerolls
      ? steps.find((x) => x.kind === "reroll")!.name
      : target && (within || target.cost === undefined)
        ? "Save for " + target.entry.name
        : pin
          ? steps[0].name
          : "Save your gold";
  if (!picks.length && !bank && result.holdReason) bank = result.holdReason;
  return {
    headline: (input.unsure ? "Likely: " : "") + call,
    ...(input.unsure
      ? { doubt: "Not every card was readable. " + input.unsure }
      : {}),
    steps,
    spend,
    remaining,
    ...(bank ? { bank } : {}),
    missed: [...new Set(missed)].slice(0, 4),
    hunt: [...new Set(hunt)].slice(0, 4),
    build,
    ...(input.unread?.length ? { unread: input.unread } : {}),
    ...(reroll
      ? {
          reroll: {
            free: !reroll.cost,
            cost: reroll.cost,
            use,
            text: rerollText,
          },
        }
      : {}),
  };
}
