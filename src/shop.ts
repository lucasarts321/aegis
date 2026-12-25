import { compareSouvenirs, type Opening } from "./souvenir.ts";
import {
  specialRating,
  isSpecialOffer,
  shopCapacity,
  REGULAR_OFFERS,
  TOOL_OFFERS,
} from "./special-shop.ts";
import type { SocketCheck } from "./reward-tools";
import type { SocketItem } from "./sockets";
import type { Placement } from "./placement";
import type { SocketText } from "./socket-text";
import { targetPlan, targetAction, type Target } from "./targets.ts";
import {
  buildRoute,
  readRoll,
  penaltyOnly,
  reachable,
  strange,
  type Route,
  type Pin,
} from "./route.ts";
import type { Book, Intel, OfferIntel } from "./intelligence";
import { analyze, rollKey } from "./augment.ts";
import type { Build } from "./community";
import {
  patterns,
  matchBuilds,
  defaultDifficulty,
  type Evidence,
} from "./patterns.ts";
import type { Entry } from "./reference";
import {
  FILL_PRICE,
  FILL_SLOTS,
  fillBudget,
  fillsSlots,
  livesCanWait,
  skillLine,
} from "./early.ts";
import { eid, slots, roleFor, teamNeed, type RunContext } from "./context.ts";
import {
  checkStats,
  closes,
  gain,
  gapPoints,
  sheet,
  statLine,
  type Sheet,
} from "./stats.ts";
import {
  rate,
  boots,
  traitsOf,
  isInventoryOnly,
  focus as heroFocus,
} from "./strategy.ts";
import { itemPoints, offerLift } from "./item-lift.ts";
import {
  abilityFit,
  buildFit,
  buildOf,
  rollFit,
  shopFit,
} from "./build-path.ts";
import {
  partRarity,
  rarityNames,
  rarityOf,
  rollWorth,
  premiums,
  shopMarkup,
} from "./roll-worth.ts";
import { fullRecipes } from "./recipes.ts";
import { fillsDamage } from "./balance.ts";
import { augmentWorth, nextIncome, outlook, shopRound } from "./run-plan.ts";

export const lifeKey = "dark_carnival_life_pickup";
export const format = (n: number) => n.toLocaleString("en-US");
export type Offer = {
  entry: Entry;
  cost: number | null;
  effect?: string;
  parent?: string;
  pinnable?: boolean;
};
export type Ranked = Offer & {
  intel?: OfferIntel;
  pattern?: string;
  quantity?: number;
  /** Planned host. An unknown index means the sockets were not read. */
  socket?: { name: string; index?: number; open?: boolean; check?: boolean };
  /** Cheap stats for a slot that would stay empty. */
  fills?: boolean;
  /** The unfinished item this part waits for in the backpack. */
  park?: string;
  /** Set on the first souvenir screen. */
  opening?: Opening;
  /** Feeds the ability this run is built around. */
  onBuild?: boolean;
  /** Its augment is a really good one for this build, or feeds the first
   * souvenir. */
  strong?: boolean;
  /** Win points its augment adds beyond its price, measured in recorded
   * games. Missing when it could not be measured. */
  gives?: number;
  score: number;
  reasons: string[];
};
type Plan = {
  placement?: Placement;
  targets: Target[];
  intel?: Intel;
  route?: Route;
  evidence?: Evidence;
  alerts: string[];
  focus: string;
  /** The stat this build is shortest on, when public runs say it matters. */
  lacks?: string;
  /** Which ability to take first. */
  skill?: string;
  /** Too early in the run for a spare life to matter. */
  livesWait?: boolean;
  holdReason?: string;
  ranked: Ranked[];
  picks: Ranked[];
  /** Keys of owned parts these picks use up. */
  consumed?: string[];
  /** Equipped items, and those whose sockets were not read. */
  equipped?: number;
  unseen?: string[];
  target?: Ranked;
  remaining: number;
  missing: number;
};
export type Input = {
  inventory?: SocketItem[];
  incoming?: SocketText;
  /** Augments already waiting beside the inventory. */
  loose?: number;
  socket?: SocketCheck;
  book?: Book;
  pin?: Pin;
  goldKnown?: boolean;
  builds?: Build[];
  catalog?: Iterable<Entry>;
  context?: RunContext;
  positions?: Record<string, string>;
  augments?: string[];
  /** Augments bought in earlier shops of this run. */
  bought?: string[];
  /** The hero's level and the stats Dota shows for it. */
  stats?: { level: number } & Partial<Sheet>;
  /** Offers that were pinned in the shop before, by id. */
  kept?: string[];
  hero: string;
  gold: number;
  lives: number;
  livesKnown?: boolean;
  owned: Entry[];
  offers: Offer[];
  round: "shop" | "souvenir";
};
const recipes: Record<string, readonly (readonly string[])[]> = fullRecipes;
const parts = new Map<string, Set<string>>();
function components(key: string) {
  const known = parts.get(key);
  if (known) return known;
  const all = new Set<string>();
  const queue = [key];
  while (queue.length) {
    const next = queue.pop()!;
    for (const route of recipes[next] ?? [])
      for (const item of route) {
        if (!all.has(item) && item !== key) {
          all.add(item);
          queue.push(item);
        }
      }
  }
  parts.set(key, all);
  return all;
}

// An offer price comes from the displayed quote. Recipe data only
// identifies overlaps and likely component consumption, never a discount.
type Part = Pick<Entry, "key" | "kind">;
// The planned purchases that together supply every part still missing.
function finishedBy(product: Entry, picks: Ranked[], owned: Part[]) {
  for (const route of recipes[product.key] ?? []) {
    const have = owned.filter((e) => e.kind === "item").map((e) => e.key);
    const missing = route.filter((k) => {
      const i = have.indexOf(k);
      if (i >= 0) have.splice(i, 1);
      return i < 0;
    });
    const found = missing.map((k) =>
      picks.find((r) => r.entry.kind === "item" && r.entry.key === k),
    );
    if (found.length > 1 && new Set(found).size === found.length)
      if (found.every((r) => r !== undefined)) return found as Ranked[];
  }
}
export function usedParts(product: Part, owned: Part[]) {
  const used = new Set<string>();
  const available = new Set(
    owned.filter((e) => e.kind === "item").map((e) => e.key),
  );
  function walk(key: string, visited: Set<string>) {
    if (visited.has(key)) return;
    visited.add(key);
    const routes = recipes[key];
    if (!routes?.length) return;
    // For alternative recipes consume only components common to every route.
    for (const part of routes[0]) {
      if (!routes.every((r) => r.includes(part))) continue;
      if (available.has(part)) used.add(part);
      else walk(part, visited);
    }
  }
  if (product.kind === "item") walk(product.key, new Set());
  return used;
}
/** Every augment known to sit in a socket. Both lists can miss some. */
function socketed(input: Input) {
  const seen = input.augments ?? [];
  const read = (input.inventory ?? []).flatMap((r) =>
    (r.bindings ?? []).map((b) => b.effect),
  );
  return read.length > seen.length ? read : seen;
}
function situation(input: Input) {
  const c = input.context ?? {};
  const held = input.owned.filter((e) => e.kind === "souvenir");
  const opener =
    held.find((e) => eid(e) === c.opener) ??
    (held.length === 1 ? held[0] : undefined);
  const { active, backpack } = slots(input.owned, input.positions);
  const phase = c.stage ?? "unknown",
    final = phase === "final",
    near = phase === "approach" || final,
    boss = near || phase === "boss";
  const need = teamNeed(c);
  const role = c.role && c.role !== "auto" ? c.role : roleFor(input.hero);
  const tank = role === "tank";
  const task = need === "balanced" || need === "unknown" ? role : need;
  const activeBuild = [...active, ...held];
  const magic = active.filter((e) => resistance.has(e.name));
  // Learned from public games, so it goes when they are turned off.
  const stats =
    c.community === false || input.round !== "shop"
      ? undefined
      : checkStats(
          input.hero,
          input.stats?.level,
          active.map((e) => e.key),
          input.stats,
        );
  const guard = !stats?.skipMagic;
  const identify = opener ? opener.name + " · " : "";
  const mission = {
    tank: "Keep the frontline alive.",
    boss: "Prioritize sustained boss damage.",
    wave: "Clear groups before they overwhelm the team.",
    damage: "Protect your damage output.",
  };
  const focus =
    identify +
    ((c.role && c.role !== "auto") || need !== "unknown"
      ? mission[task]
      : heroFocus(input.hero));
  const alerts: string[] = [];
  const known = input.livesKnown !== false;
  // Before a boss one life is still kept, but no more than one.
  const early = livesCanWait(input.stats?.level) && !final;
  const wait = early && !boss;
  if (tank && known && input.lives === 0)
    alerts.push(
      wait
        ? "Zero extra lives on the frontline. Items help more this early. Buy a life from level 8."
        : "Zero extra lives on the frontline. Your team is exposed if you fall. Prioritize a revive.",
    );
  if (
    need !== "unknown" &&
    need !== "balanced" &&
    c.team?.length === 3 &&
    (!c.need || c.need === "auto")
  )
    alerts.push(
      "Estimated lineup gap · " + mission[need] + " Confirm your team’s needs.",
    );
  if (input.round === "shop") {
    const eul = input.offers.find((o) => o.entry.key === "cyclone");
    if (eul && !active.some((e) => ["cyclone", "wind_waker"].includes(e.key))) {
      const label =
        "Eul’s" +
        (eul.cost != null ? " · " + format(eul.cost) + " gold" : "") +
        " · " +
        (near
          ? "High priority near the final boss."
          : "High priority for escaping danger.");
      const full =
        active.length >= 6 &&
        !active.some((e) => usedParts(eul.entry, input.owned).has(e.key));
      alerts.push(
        label +
          " " +
          (backpack.some((e) => e.key === "cyclone")
            ? "Already in your backpack. Check the cost of a swap."
            : full
              ? need === "damage" || need === "boss"
                ? "All six slots are full. Keep your damage items active while the team needs damage."
                : "All six slots are full. Check which item and socket you would give up first."
              : eul.cost != null && eul.cost > input.gold
                ? final
                  ? "Short by " + format(eul.cost - input.gold) + " gold."
                  : "Short by " + format(eul.cost - input.gold) + " gold."
                : "Check the cost against the next fight."),
      );
    }
    if (boss && (guard || magic.length))
      alerts.push(
        magic.length
          ? "Magic protection equipped · " +
              magic.map((e) => e.name).join(", ") +
              ". Check the incoming spell damage."
          : "Check magic resistance before the boss. No dedicated protection identified in your active items.",
      );
  }
  return {
    active,
    backpack,
    activeBuild,
    // Follows public games, so it goes when they are turned off.
    build:
      c.community === false
        ? undefined
        : buildOf(input.hero, opener?.name, socketed(input), input.bought),
    matches:
      c.community === false || !opener
        ? undefined
        : patterns(
            matchBuilds(
              input.builds ?? [],
              input.hero,
              c.difficulty ?? defaultDifficulty,
              opener.name,
            ),
            input.catalog,
          ),
    opener,
    held,
    phase,
    final,
    boss,
    near,
    role,
    tank,
    task,
    need,
    magic,
    stats,
    guard,
    early,
    wait,
    skill:
      c.community === false
        ? undefined
        : skillLine(input.hero, input.stats?.level),
    focus,
    alerts,
    known,
  };
}
export type Situation = ReturnType<typeof situation>;
const shared = new Set(["vladmir", "ristuls_devotion"]);
const resistance = new Set([
  "Cloak",
  "Glimmer Cape",
  "Pipe of Insight",
  "Eternal Shroud",
  "Hood of Defiance",
  "Shawl",
  "Mage Slayer",
  "Trickster Cloak",
  "Arcanist's Armor",
  "Prince's Knife",
]);
const same = (a: Entry, b: Entry) => a.kind === b.kind && a.key === b.key;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const capped = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

// The marginal value of the next heart is recalculated at the projected count.
// Boss approach still allows a future shop. Only "final" assumes no next shop.
function heart(lives: number, s: Situation) {
  if (!s.known)
    return {
      score: 0,
      reason: "Check your extra lives before buying a revive.",
    };
  if (lives >= 3) return { score: 0, reason: "All three hearts are full." };
  if (!lives)
    return {
      score: s.tank || s.boss ? 100 : s.phase === "wave" ? 78 : 92,
      reason: s.tank
        ? "Protect the team. A tank without a revive risks exposing everyone."
        : s.boss
          ? "Get back into the boss fight if you fall."
          : "Weigh the first revive against your next core upgrade.",
    };
  if (s.final)
    return {
      score: lives === 1 ? (s.tank ? 94 : 85) : s.tank ? 84 : 72,
      reason: "Spend on another chance to finish the final boss.",
    };
  if (s.boss)
    return {
      score:
        lives === 1
          ? s.tank
            ? 83
            : s.phase === "approach" && s.task === "damage"
              ? 39
              : 65
          : s.tank
            ? 62
            : 34,
      reason:
        "Keep a reserve for the boss without delaying a stronger upgrade.",
    };
  return {
    score: s.tank && s.phase === "wave" && lives === 1 ? 50 : 30,
    reason: "Preserve your budget for core upgrades. Reassess before a boss.",
  };
}

// Items whose active ability has numbers to strengthen.
const pressed = new Set(
  (
    "arcane_boots mekansm guardian_greaves pipe crimson_guard solar_crest " +
    "cyclone wind_waker glimmer_cape force_staff hurricane_pike shivas_guard " +
    "dagon dagon_5 ethereal_blade rod_of_atos gungir orchid bloodthorn " +
    "nullifier sheepstick black_king_bar satanic mjollnir manta blade_mail " +
    "lotus_orb urn_of_shadows spirit_vessel ancient_janggo boots_of_bearing " +
    "phase_boots mask_of_madness silver_edge invis_sword veil_of_discord"
  ).split(" "),
);
function statsHost(
  input: Input,
  s: Situation,
  allow: (e: Entry) => boolean = () => true,
) {
  const freq = (e: Entry) => s.matches?.stats.get(e.name) ?? 0;
  return s.active
    .filter(
      (x) =>
        !isInventoryOnly(x) &&
        !input.context?.fullSockets?.includes(eid(x)) &&
        allow(x),
    )
    .sort(
      (a, b) => freq(b) - freq(a) || traitsOf(b).length - traitsOf(a).length,
    )[0];
}

function assess(
  o: Offer,
  input: Input,
  s: Situation,
  targets: Target[],
): Ranked {
  const { owned, hero } = input,
    e = o.entry;
  const { active, opener, task, magic, held } = s;
  const finish = (score: number, ...reasons: string[]): Ranked => ({
    ...o,
    score: capped(score),
    reasons: reasons.filter(Boolean),
  });
  if (e.key === lifeKey) {
    const h = heart(input.lives, s);
    return finish(h.score, h.reason);
  }
  if (
    input.round === "shop" &&
    (e.kind === "upgrade" || e.kind === "ability") &&
    penaltyOnly(o)
  )
    return finish(
      0,
      o.effect + ". Only a penalty is confirmed. Check the full card.",
    );
  const swap = targets.find(
    (t) =>
      t.action === "replace" && t.state === "ready" && t.offerId === eid(e),
  );
  if (swap)
    return finish(78, swap.call + ". " + swap.effect + ".", swap.reason);
  const gear = active.filter((x) => !isInventoryOnly(x));
  if (
    (e.kind === "ability" ||
      (targets.length &&
        e.kind === "upgrade" &&
        (e.key.startsWith("relic_") ||
          e.key === "item_stats" ||
          e.key === "item_active"))) &&
    gear.length &&
    gear.every((x) => input.context?.fullSockets?.includes(eid(x)))
  )
    return finish(
      0,
      "All known active sockets are full. Check for a compatible host first.",
    );
  // Another augment is wasted gold while earlier ones still wait for a socket.
  // The opening souvenir is worth making room for.
  const waiting = input.loose ?? 0;
  if (
    waiting &&
    input.round === "shop" &&
    (e.kind === "ability" || e.kind === "upgrade") &&
    !isSpecialOffer(e) &&
    !(opener && e.key === "relic_" + opener.key) &&
    (input.inventory ?? []).reduce((n, r) => n + r.empty, 0) <= waiting
  )
    return finish(
      0,
      (waiting > 1
        ? "Place your " + waiting + " unused augments"
        : "Place your unused augment") +
        " first. No socket is known to be free for another one.",
    );
  const special = specialRating(o, input, s, targets);
  if (special) return finish(special.score, ...special.reasons);
  if (e.kind === "upgrade") {
    if (e.key.startsWith("random_")) {
      if (!held.length)
        return finish(
          0,
          "Confirm a souvenir before choosing a random augment.",
        );
      // Only free post-boss boards can offer this reward.
      return finish(0, "Check the reward type.");
    }
    if (e.key === "item_stats") {
      const freq = (e: Entry) => s.matches?.stats.get(e.name) ?? 0;
      const host = statsHost(input, s);
      if (host && freq(host))
        s.matches!.evidence.notes.push(
          "Check " +
            host.name +
            " first. If full, choose a compatible active item with space.",
        );
      return host
        ? finish(
            // Worth it from the first shops on. In public games it beats any
            // other augment bought in the same shop, for every hero.
            84,
            "Improve an equipped item without replacing it. Check " +
              host.name +
              " for a compatible socket." +
              (freq(host)
                ? " " +
                  freq(host) +
                  " matching builds used it there. If full, check your other active items."
                : ""),
            o.effect ?? "",
          )
        : finish(0, "Confirm a compatible item first.");
    }
    if (e.key === "item_active") {
      const host = statsHost(input, s, (x) => pressed.has(x.key));
      return host
        ? finish(
            50,
            "Strengthens the active ability of " +
              host.name +
              ". AEGIS has no record yet of how much that helps.",
            o.effect ?? "",
          )
        : finish(0, "None of your items with an active ability has room.");
    }
    const target = held.find((x) => e.key === "relic_" + x.key);
    if (!target) return finish(0, "This augment needs its matching souvenir.");
    return finish(
      target === opener ? 98 : 74,
      (target === opener ? "Strengthen your opening pick, " : "Strengthen ") +
        target.name +
        "." +
        (o.effect ? " " + o.effect + "." : ""),
      "Check socket space and the rolled drawback.",
    );
  }
  if (e.kind !== "ability" && owned.some((a) => same(a, e)))
    return finish(
      0,
      s.backpack.some((a) => same(a, e))
        ? "In your backpack. Check the active slot before using it."
        : "Already owned.",
    );
  const base = rate(hero, e, s.activeBuild);
  if (base.score === 0 || base.score < 25)
    return finish(base.score, ...base.reasons);
  const used = usedParts(e, owned);
  const fit =
    e.kind === "item" && e.key !== "cyclone" && s.build
      ? shopFit(
          hero,
          { key: e.key, cost: o.cost },
          input.gold,
          active.length,
          s.build,
          input.offers.find((x) => x.entry.name === o.parent)?.entry.key,
        )
      : undefined;
  let score =
    fit === undefined
      ? base.score
      : Math.max(12, Math.min(86, Math.round(52 + 16 * fit)));
  const why: string[] = [];
  const add = (points: number, explanation: string) => {
    score += points;
    why.push(explanation);
  };
  const tags = traitsOf(e);
  const has = (...traits: string[]) => traits.some((t) => tags.includes(t));
  const rollText = (input.augments ?? []).map(norm);
  // A free reward's red strip is a separate cost. Compare it once, after
  // scoring souvenir synergies, without treating it as a rolled augment.
  const bonus = input.round === "shop" ? (o.effect ?? "") : "";
  const bonusTag = norm(bonus);
  const isUpgrade = e.kind === "ability";
  if (used.size) {
    add(
      // With a part in hand winners finish most things, except the rare ones.
      fit === undefined ? 9 : fit <= strange * 2 ? 14 : 26,
      "Finish an upgrade from " +
        owned
          .filter((x) => x.kind === "item" && used.has(x.key))
          .map((x) => x.name)
          .join(", ") +
        ".",
    );
  }
  if (opener) {
    const source = traitsOf(opener),
      desc = norm(opener.description ?? "");
    const related = isUpgrade && desc.includes(norm(e.name));
    const onCard = bonus.split("·")[0]?.trim();
    const linked =
      !!onCard &&
      bonus.includes("·") &&
      norm(onCard).length > 3 &&
      desc.includes(norm(onCard));
    const extra = rollText.some(
      (x) =>
        x.includes(norm(opener.name)) ||
        (isUpgrade && x.includes(norm(e.name))),
    );
    if ((related || linked) && (!bonus || readRoll(bonus).upside > 0)) {
      const bounces = /bounce|radius|targets/.test(bonusTag);
      add(
        (bonus && readRoll(bonus).uncertain
          ? 18
          : bounces && s.boss
            ? 13
            : 32) + (extra ? 5 : 0),
        (bonus ? bonus + ". " : "") +
          opener.name +
          " supports " +
          (related ? e.name : onCard) +
          "." +
          (bounces
            ? s.boss
              ? " Extra targets may be scarce against a lone boss."
              : " Extra hits help clear groups."
            : ""),
      );
    } else if (isUpgrade && rollText.some((x) => x.includes(norm(e.name))))
      add(11, "Build on your previous " + e.name + " upgrades.");
    else if (
      isUpgrade &&
      (task === "damage" || task === "boss") &&
      !/damage|attack|critical/.test(bonusTag)
    ) {
      add(
        -13,
        "Hold for a damage upgrade that directly supports " + opener.name + ".",
      );
    } else if (fit !== undefined) {
      // The hero's record already covers what goes with an attack or a spell.
    } else if (source.includes("onHit") && has("speed", "reach")) {
      add(
        15 + (extra ? 4 : 0),
        has("speed")
          ? "More attacks give " + opener.name + " more chances to trigger."
          : "Keep attacking from range to sustain " + opener.name + ".",
      );
    } else if (source.includes("spell") && has("spellDrain", "spell", "cycle"))
      add(11, "Support the spell build enabled by " + opener.name + ".");
    else if (
      source.some(
        (t) => !["utility", "movement"].includes(t) && tags.includes(t),
      )
    )
      add(
        7,
        "Reinforces " +
          opener.name +
          " through a shared " +
          (has("damage", "speed", "onHit") ? "attack" : "build") +
          " benefit.",
      );
  }
  if (isUpgrade && bonus) {
    if (/damage/.test(bonusTag) && !/(?:damage|attack speed)\s*-/i.test(bonus))
      add(s.boss ? 9 : 5, "Improves damage on a confirmed ability roll.");
    if (/attack speed\s*[-−]/i.test(bonus))
      add(-6, "This roll also costs attack speed.");
    if (!why.some((r) => r.includes(bonus))) why.push(bonus);
  }
  if (task === "tank" && has("health", "armor", "barrier", "heal"))
    add(s.need === "tank" ? 17 : 6, "Adds durability for frontline duty.");
  if (
    s.need === "tank" &&
    has("damage", "speed", "spell", "onHit") &&
    !has("armor", "barrier", "health", "heal", "control")
  )
    add(
      -12,
      "Your team needs frontline coverage more than another pure damage purchase.",
    );
  if (
    task === "wave" &&
    (has("control", "summon") ||
      /cleave|chain lightning|splash|multiple enemies/i.test(
        e.description ?? "",
      ))
  )
    add(s.need === "wave" ? 15 : 6, "Helps control a wave.");
  if (
    (task === "boss" || task === "damage") &&
    has("damage", "speed", "spell", "onHit", "debuff")
  )
    add(
      s.need === "boss" || s.need === "damage" ? 14 : s.boss ? 10 : 4,
      task === "boss"
        ? "Support sustained damage against a boss."
        : "Keep damage output up for the team.",
    );
  // Eul's keeps its own rule. It is usually upgraded before the last round.
  const lean =
    e.kind === "item" &&
    e.key !== "cyclone" &&
    input.context?.community !== false
      ? itemPoints(offerLift(hero, e.key))
      : 0;
  if (lean && score >= 42)
    add(
      lean,
      lean > 0
        ? "Finished builds with it win more often in public games."
        : "Finished builds with it win less often in public games.",
    );
  if (s.stats && e.kind === "item") {
    const adds = gain(
      hero,
      s.stats.level,
      active.map((a) => a.key),
      e.key,
      used,
    );
    const gap = adds && gapPoints(s.stats, adds);
    if (gap?.points) add(gap.points, gap.reason);
  }
  if (e.key === "cyclone") {
    score = Math.max(score, s.near ? 99 : s.boss ? 93 : 84);
    why.unshift(
      s.near
        ? "Prioritize Eul’s escape before the final boss."
        : "Eul’s gives you an escape when the next fight turns dangerous.",
    );
  }
  // Winners avoid some finished items however much resistance they give. Few
  // buy an expensive one early because they can't pay for it, so one out of
  // reach is judged by how they treat it later in a run.
  const habit =
    fit !== undefined && o.cost != null && o.cost > input.gold
      ? Math.max(
          fit,
          ...[3, 5].map((n) =>
            n > active.length
              ? (buildFit(hero, e.key, n, s.build) ?? fit)
              : fit,
          ),
        )
      : fit;
  const avoided =
    habit !== undefined &&
    habit <= strange &&
    e.key in fullRecipes &&
    !s.near &&
    !s.boss;
  // Public runs of some heroes gain nothing from resistance items.
  if (resistance.has(e.name) && !avoided && s.guard) {
    const direct = [
      "Cloak",
      "Glimmer Cape",
      "Pipe of Insight",
      "Hood of Defiance",
      "Eternal Shroud",
    ].includes(e.name);
    const need = !magic.length || magic.every((a) => used.has(a.key));
    score = Math.max(
      score,
      (need ? (s.boss ? 78 : 62) : s.boss ? 56 : 40) +
        (s.need === "tank" && need ? 12 : s.tank ? 5 : 0) +
        (used.size ? 6 : 0),
    );
    why.unshift(
      (direct ? "Magic resistance" : "Spell protection") +
        (need
          ? " fills a defensive gap."
          : " overlaps with " + magic[0].name + "."),
    );
  }
  if (
    s.final &&
    (/reroll|gold over|per stage|each shop/i.test(base.reasons[0] ?? "") ||
      (e.category === "Component" && !used.size && !bonus))
  )
    add(-25, "Little time remains for a future payoff.");
  if (
    e.kind === "item" &&
    active.length >= 6 &&
    !active.some((a) => used.has(a.key))
  ) {
    // An affordable companion upgrade may release an active slot. The search
    // checks net space and orders the upgrade ahead of any new equipment.
    why.unshift("Needs an active slot. Finish a space-saving upgrade first.");
  }
  // The augments decide a run. A finished item brings those of its parts.
  if (input.round === "shop" && e.kind === "item") {
    const rolls = rollsOn(o, input, s);
    const worth = rolls.reduce((n, w) => n + w.points, 0);
    // Without an augment an item stays just below one that has a great one.
    if (e.key !== "cyclone")
      score =
        avoided && worth <= 0 && !used.size
          ? Math.min(score, 44)
          : score > 88
            ? Math.min(92, 88 + (score - 88) / 4)
            : score;
    if (avoided && used.size && worth >= 20) score += 12;
    if (worth) {
      const best = rolls.sort((a, b) => b.points - a.points)[0];
      score = Math.min(Math.max(score, 94), score + Math.min(34, worth));
      if (best.points > 0)
        why.unshift(
          (o.effect ? "Carries " : "Brings ") +
            (best.rarity > 2
              ? "a " + rarityNames[best.rarity].toLowerCase() + " "
              : "") +
            best.effect +
            (best.opener ? " for your first souvenir." : "."),
        );
    }
  }
  // A repeated finish can break a close call. Preserve weak-fit exclusions,
  // role gaps, shop pricing, protection for revives and final-shop constraints.
  const m = s.matches;
  let pattern: string | undefined;
  if (m && e.kind === "item" && e.key !== "black_king_bar" && score >= 42) {
    const direct = m.gear.has(e.name);
    const goal = direct ? e.name : !s.near ? m.parts.get(e.key) : undefined;
    if (goal && (direct || !owned.some((a) => a.name === goal))) {
      const count = m.gear.get(goal)!;
      const hint =
        (direct ? goal : e.name + " builds into " + goal) +
        " · " +
        count +
        "/" +
        m.evidence.count +
        " matching builds.";
      const safe =
        !s.tank &&
        s.task !== "tank" &&
        !s.near &&
        s.active.length < 6 &&
        o.cost != null &&
        o.cost <= input.gold;
      if (safe && score < 95) score += Math.min(95 - score, direct ? 5 : 2);
      pattern = hint;
      why.push(hint);
      if (m.stats.has(goal) && !input.context?.fullSockets?.includes(eid(e))) {
        const note =
          "Consider leaving a socket on " + goal + " for Item Base Stats.";
        if (!m.evidence.notes.includes(note)) m.evidence.notes.push(note);
      }
      if (o.cost != null && o.cost > input.gold && !direct)
        m.evidence.notes.push(
          hint + " Short by " + format(o.cost - input.gold) + " gold.",
        );
    }
  }
  if (bonus) {
    const roll = readRoll(bonus);
    if (roll.downside && !roll.upside) {
      score = Math.min(39, score - 18);
      why.unshift(
        bonus + ". Only a penalty is confirmed. Check the full card.",
      );
    } else if (roll.downside && !/attack speed\s*[-−]/i.test(bonus)) {
      score -= 6;
      why.unshift(bonus + ". Weigh the drawback against the benefit.");
    }
    if (
      roll.uncertain &&
      !roll.upside &&
      (e.kind === "ability" || e.kind === "item")
    )
      why.unshift("Check the full roll before valuing " + bonus + ".");
  }
  const assessed = finish(score, ...why, ...base.reasons);
  if (pattern) assessed.pattern = pattern;
  return assessed;
}
/** Win points of an augment, from recorded games. A penalty beside the bonus
 * takes a little off. */
function measure(r: Ranked, input: Input, s: Situation, markup: number) {
  if (!r.effect || penaltyOnly(r)) return;
  if (r.entry.kind !== "item" && r.entry.kind !== "ability") return;
  const subject =
    r.entry.kind === "ability" ? r.entry.name : r.effect.split(" · ")[0];
  const key = rollKey(input.book, input.hero, r.effect, r.entry.name);
  if (!key) return;
  const v = augmentWorth(
    {
      key,
      rarity: rarityOf(r, markup) || 1,
      part: r.entry.kind === "item",
    },
    s.opener?.key,
    (input.augments ?? []).filter((t) => norm(t).startsWith(norm(subject)))
      .length,
  );
  return v === undefined ? undefined : v - readRoll(r.effect).downside * 0.3;
}
/** The cards whose augments come with this one: itself or parts beneath it. */
const carriers = (o: Offer, input: Input) =>
  o.effect
    ? [o]
    : input.offers.filter(
        (x) =>
          x.parent === o.entry.name &&
          !input.owned.some((a) => same(a, x.entry)),
      );
/** The augments a card brings, its own or those of the parts beneath it. */
function rollsOn(o: Offer, input: Input, s: Situation) {
  const markup = shopMarkup(input.offers);
  return carriers(o, input).flatMap((x) => {
    const w = rollWorth(input.hero, s, x, markup);
    return w?.points ? [{ ...w, effect: x.effect! }] : [];
  });
}
/** Win points of the augments on a card. The ones that could not be measured
 * count by how readily winners take them. */
function augmentsOn(o: Offer, input: Input, s: Situation, ranked: Ranked[]) {
  const markup = shopMarkup(input.offers);
  return carriers(o, input).reduce((n, x) => {
    const gives = ranked.find((r) => same(r.entry, x.entry))?.gives;
    if (gives !== undefined) return n + gives;
    const w = rollWorth(input.hero, s, x, markup);
    if (!w?.points) return n;
    return n + w.points / 20 + (w.points > 0 ? premiums[w.rarity] / 1000 : 0);
  }, 0);
}
// Augments decide a run more than any item, and they only add up on the same
// ability. Rank each one by what winners on this build do when offered it.
function followBuild(
  input: Input,
  s: Situation,
  ranked: Ranked[],
  targets: Target[],
  feeds: (r: Ranked) => boolean = () => false,
) {
  const { build } = s;
  if (!build) return;
  // The first souvenir's own ability leads until the player settles elsewhere.
  const settled = build.held > 1;
  const named = settled ? [] : ranked.filter((r) => r.score > 0 && feeds(r));
  for (const r of ranked) {
    const e = r.entry;
    if (r.score <= 0 || penaltyOnly(r)) continue;
    if (e.kind !== "ability") continue;
    // A roll that replaces a bad socket is judged against that socket.
    if (targets.some((t) => t.action === "replace" && t.offerId === eid(e)))
      continue;
    const own = e.name === build.ability;
    const fit =
      (r.intel && rollFit(input.hero, build, r.intel.key)) ??
      abilityFit(input.hero, build, e.key) ??
      (own ? 1 : -0.5);
    // An unread effect may be a bad one, so it earns nothing.
    if ((own || fit >= 0.3) && !r.effect) {
      r.score = Math.min(r.score, 41);
      continue;
    }
    if (own || fit >= 0.3) {
      r.onBuild = fit >= 0;
      const top = named.length && !named.includes(r) ? 78 : 94;
      r.score = Math.max(
        r.score,
        Math.min(top, Math.round(56 + 16 * fit + (r.intel?.bonus ?? 0))),
      );
      r.reasons.unshift(
        own
          ? "Builds up " + build.ability + ", your main ability."
          : "Winners add this to a " + build.ability + " build.",
      );
    } else if (!named.includes(r)) {
      r.score = Math.min(r.score, Math.max(5, Math.round(38 + 12 * fit)));
      r.reasons.unshift("Not part of your " + build.ability + " build.");
    }
  }
}
/** Win points of difference that are too close to call. */
const CLOSE = 0.5;
/** Gold the shop's own rules already need: augments, lives, tools and Eul's,
 * and what a pinned augment will still cost once the next income is in. */
function claims(input: Input, first: Plan) {
  const shop = shopRound(input.stats?.level, input.context?.stage);
  if (!shop) return 0;
  const special = (r: Ranked) =>
    (r.entry.kind !== "item" && r.gives === undefined) ||
    r.entry.key === "cyclone" ||
    r.entry.key === lifeKey ||
    !!(r.parent && r.strong);
  const spent = first.picks
    .filter(special)
    .reduce((n, r) => n + r.cost! * (r.quantity ?? 1), 0);
  const pin = first.route?.pin;
  const kept = pin && first.ranked.find((r) => eid(r.entry) === pin.id);
  return (
    spent +
    (kept && special(kept) ? Math.max(0, pin.cost - nextIncome(shop)) : 0)
  );
}
const ALL_DEFENSE = "Your gear is all defense so far. This adds damage.";
/** Plays the coming shops forward and follows the plan that ends best: what
 * to buy now and what to keep for later. The rules above still decide about
 * augments that could not be measured, Eul's, lives, cheap items without a
 * reason and items that never suit the hero. */
function lookAhead(
  input: Input,
  s: Situation,
  strategy: Strategy,
  ranked: Ranked[],
  claimed: number,
) {
  if (input.context?.community === false || input.goldKnown === false) return;
  const shop = shopRound(input.stats?.level, input.context?.stage);
  if (!shop) return;
  const loose = (r: Ranked) => r.entry.kind !== "item";
  // A loose augment competes for the same gold, and needs an open socket.
  const open =
    !s.active.length ||
    s.active.some(
      (e) =>
        !isInventoryOnly(e) && !input.context?.fullSockets?.includes(eid(e)),
    );
  // It has to earn its price, and clearly so when it does not feed the build.
  // In the last shop gold has no other use left, so
  // there it only has to help.
  const earns = (r: Ranked) =>
    r.gives !== undefined &&
    r.cost !== null &&
    (s.final
      ? r.gives + r.cost / 1000 > 0.3
      : r.gives > (r.strong || strategy?.feeds(r) ? 0 : 0.5));
  const named = (r: Ranked) =>
    loose(r) ? r.entry.key + "|" + r.effect : r.entry.key;
  const cards = ranked.filter(
    (r) =>
      (open && loose(r) && earns(r)) ||
      (r.entry.kind === "item" &&
        !r.parent &&
        r.cost !== null &&
        r.score >= 25 &&
        r.entry.key !== "cyclone" &&
        !penaltyOnly(r) &&
        !aimless(input, s, strategy, r) &&
        (s.active.length < 6 ||
          s.active.some((a) => usedParts(r.entry, input.owned).has(a.key)))),
  );
  const look = (cards: Ranked[], bought?: Ranked) => {
    const used = bought ? usedParts(bought.entry, input.owned) : new Set();
    const left = s.active.filter((e) => !used.has(e.key));
    return outlook(
      {
        hero: input.hero,
        round: shop,
        gold: Math.max(0, input.gold - claimed - (bought?.cost ?? 0)),
        free: Math.max(0, 6 - left.length - Number(!!bought)),
        owned: [
          ...input.owned.filter((e) => e.kind === "item" && !used.has(e.key)),
          ...(bought ? [bought.entry] : []),
        ].map((e) => e.key),
        opener: s.opener?.key,
      },
      cards
        .map((r) => ({
          key: named(r),
          cost: r.cost!,
          pinnable: r.pinnable,
          poor: r.score < 42,
          // Its augments, at what they did in recorded games where that is known.
          bonus: loose(r) ? r.gives : augmentsOn(r, input, s, ranked),
          loose: loose(r),
        }))
        .sort((a, b) => a.key.localeCompare(b.key)),
    );
  };
  let seen = look(cards);
  // An all defense build gets the damage item that suits the run best, and the
  // rest of the gold is planned around it.
  const gain = (r: Ranked) => seen?.get(named(r))?.gain ?? -99;
  const [missing] = cards
    .filter((r) => !loose(r) && fillsDamage(input.hero, s.active, r.entry))
    .sort(
      (a, b) =>
        Number(b.cost! <= input.gold - claimed) -
          Number(a.cost! <= input.gold - claimed) || gain(b) - gain(a),
    );
  const damage =
    missing && missing.cost! <= input.gold - claimed ? missing : undefined;
  if (damage)
    seen = look(
      cards.filter((r) => r !== damage),
      damage,
    );
  const planned: { buy: Set<Ranked>; skip: Set<Ranked>; hold?: Ranked } = {
    buy: new Set(),
    skip: new Set(),
  };
  if (damage) {
    damage.score = Math.max(damage.score, 90);
    damage.reasons.push(ALL_DEFENSE);
    planned.buy.add(damage);
  }
  for (const r of cards) {
    if (r === damage) continue;
    const view = seen?.get(named(r));
    if (!view) continue;
    // Too close to call, so finishing something already started wins.
    if (
      !view.buy &&
      r.cost! <= input.gold &&
      Math.abs(view.gain) < CLOSE &&
      (usedParts(r.entry, input.owned).size || (loose(r) && r.strong))
    )
      continue;
    if (view.buy) {
      r.score = Math.max(r.score, Math.round(82 + Math.min(12, 4 * view.gain)));
      planned.buy.add(r);
      r.reasons.push(
        loose(r)
          ? "In recorded games it did more for " +
              input.hero +
              " than its price does elsewhere."
          : "The rest of the run looks best with it.",
      );
    } else if (
      view.hold &&
      r.pinnable !== false &&
      // In the first shops a card far out of reach is no goal, unless a part of
      // it is already owned. Later, keeping
      // one on show costs nothing and replayed runs ended better with it.
      (shop > 3 ||
        reachable(r.cost!, input, s.active.length) ||
        usedParts(r.entry, input.owned).size > 0)
    ) {
      planned.hold = r;
      if (r.cost! > input.gold) r.score = Math.max(r.score, 80);
      else {
        r.score = Math.min(r.score, 41);
        planned.skip.add(r);
      }
      r.reasons.push("Worth keeping for the next shop.");
    } else if (
      (!r.effect || loose(r)) &&
      (r.cost! <= input.gold || r.score >= 58)
    ) {
      r.score = Math.min(r.score, r.cost! <= input.gold ? 41 : 57);
      planned.skip.add(r);
    }
  }
  if (
    missing &&
    !damage &&
    !s.final &&
    missing.pinnable !== false &&
    reachable(missing.cost!, input, s.active.length)
  ) {
    planned.hold = missing;
    planned.skip.delete(missing);
    missing.score = Math.max(missing.score, 80);
    missing.reasons.push(ALL_DEFENSE);
  }
  // The look ahead only knows whole cards. Gold it means to keep must not drift
  // into loose parts, so each one needs a reason of its own. Parts that fix a
  // low stat early are added later, by fillSlots.
  if (!s.final)
    for (const r of ranked)
      if (!planned.buy.has(r) && stray(strategy, r)) planned.skip.add(r);
  for (const r of ranked)
    if (loose(r) && r.gives !== undefined && !cards.includes(r)) {
      r.score = Math.min(r.score, 41);
      planned.skip.add(r);
    }
  return planned;
}
/** A loose part with no strong augment. Buying a pinned card piece by piece
 * fills slots with parts that do little on their own, and runs replayed that
 * way ended worse than when the gold waited for the whole card. */
function stray(strategy: Strategy, r: Ranked) {
  const e = r.entry;
  return (
    !!strategy &&
    e.kind === "item" &&
    !!r.cost &&
    !fullRecipes[e.key]?.length &&
    !isInventoryOnly(e) &&
    e.key !== lifeKey &&
    !boots.has(e.name) &&
    !r.strong
  );
}
type Strategy = ReturnType<typeof buildRoute>;
/** Why a cheap item is worth a slot this early, if it is. `proven` means an
 * augment or a stat gap backs it, not only the item it builds into. */
function cheapCase(
  input: Input,
  s: Situation,
  strategy: Strategy,
  r: Ranked,
  keys: string[],
  basket?: Sheet,
) {
  const augment = strategy?.great(r);
  const gap = closes(
    s.stats,
    gain(input.hero, input.stats!.level, keys, r.entry.key),
    basket,
  );
  const goes = strategy?.into(r.entry.key);
  if (!augment && !gap && !goes) return;
  return {
    proven: !!augment || !!gap,
    worth: ((augment ? 10 : 0) + (gap?.worth ?? 0)) * (goes ? 1.5 : 1),
    why: [
      augment && r.effect + ". A strong augment for your build.",
      gap?.reason,
      goes &&
        "Builds into " +
          goes.name +
          (goes.through ? " through " + goes.through : "") +
          (goes.have.length ? " with your " + goes.have.join(" and ") : "") +
          ".",
    ].filter((x) => !!x) as string[],
  };
}
/** Early on, a cheap item needs a reason: a strong augment, a stat the hero is
 * short on, or an item the build wants that it goes into. Finishing something
 * already owned, a first pair of boots and a proven item are fine as well. */
function aimless(input: Input, s: Situation, strategy: Strategy, r: Ranked) {
  return (
    !!strategy &&
    fillsSlots(input.hero, input.stats?.level) &&
    !s.final &&
    input.context?.community !== false &&
    r.entry.kind === "item" &&
    !!r.cost &&
    r.cost <= FILL_PRICE &&
    !isInventoryOnly(r.entry) &&
    r.entry.key !== lifeKey &&
    !boots.has(r.entry.name) &&
    !strategy.proven(r) &&
    !usedParts(r.entry, input.owned).size &&
    !cheapCase(
      input,
      s,
      strategy,
      r,
      s.active.map((e) => e.key),
    )
  );
}
/** Puts spare gold into cheap items while slots are empty early in a run, and
 * only for a reason: a really good augment for the build, or a stat the hero is
 * short on. Parts of items the build wants go first. Returns the gold left. */
function fillSlots(
  input: Input,
  s: Situation,
  ranked: Ranked[],
  picks: Ranked[],
  left: number,
  strategy: Strategy,
  goal?: { name: string; cost: number },
) {
  const level = input.stats?.level;
  if (
    !fillsSlots(input.hero, level) ||
    s.near ||
    input.context?.community === false
  )
    return left;
  const items = () => picks.filter((r) => r.entry.kind === "item");
  const gone = new Set(
    items().flatMap((r) => [...usedParts(r.entry, input.owned)]),
  );
  const held = s.active
    .filter((e) => !gone.has(e.key) && !isInventoryOnly(e))
    .map((e) => e.key);
  const start = s.active.map((e) => e.key);
  let budget = fillBudget(left, goal?.cost);
  for (let n = 0; n < 3; n++) {
    const keys = [...held, ...items().map((r) => r.entry.key)];
    if (keys.length >= FILL_SLOTS) break;
    const has = sheet(input.hero, level!, start),
      then = sheet(input.hero, level!, keys);
    const basket =
      has &&
      then &&
      (Object.fromEntries(
        Object.entries(then).map(([k, v]) => [k, v - has[k as keyof Sheet]]),
      ) as Sheet);
    const best = ranked
      .filter(
        (r) =>
          r.entry.kind === "item" &&
          r.score > 0 &&
          !!r.cost &&
          r.cost <= Math.min(budget, FILL_PRICE) &&
          !isInventoryOnly(r.entry) &&
          !penaltyOnly(r) &&
          !usedParts(r.entry, input.owned).size &&
          r.entry.name !== goal?.name &&
          !keys.includes(r.entry.key) &&
          // A part on the card of something in the basket comes with it.
          !items().some(
            (p) =>
              r.parent === p.entry.name ||
              components(p.entry.key).has(r.entry.key) ||
              components(r.entry.key).has(p.entry.key),
          ) &&
          !(
            boots.has(r.entry.name) &&
            [...s.active, ...items().map((x) => x.entry)].some((e) =>
              boots.has(e.name),
            )
          ),
      )
      .flatMap((r) => {
        const c = cheapCase(input, s, strategy, r, keys, basket);
        return c?.proven
          ? { r, worth: c.worth / (r.cost! + 200), why: c.why }
          : [];
      })
      .sort((a, b) => b.worth - a.worth)[0];
    if (!best) break;
    best.r.fills = true;
    best.r.reasons = best.why;
    picks.push(best.r);
    budget -= best.r.cost!;
    left -= best.r.cost!;
  }
  return left;
}
/** Plan one shop. The shop's own rules go first and claim their gold, then the
 * look ahead over the rest of the run decides about the items. */
export function plan(input: Input): Plan {
  const first = planShop(input);
  return input.round === "shop" &&
    !first.missing &&
    input.goldKnown !== false &&
    input.context?.community !== false &&
    shopRound(input.stats?.level, input.context?.stage)
    ? planShop(input, claims(input, first))
    : first;
}
function planShop(input: Input, claimed?: number): Plan {
  const { gold, round, owned, lives } = input;
  if (![gold, lives].every((x) => Number.isSafeInteger(x) && x >= 0))
    throw Error("Invalid balance or lives");
  const tools = input.offers.filter((o) => isSpecialOffer(o.entry)).length;
  if (
    round === "shop" &&
    (tools > TOOL_OFFERS || input.offers.length > shopCapacity(tools))
  )
    throw Error(
      `Select up to ${REGULAR_OFFERS} shop offers plus ${TOOL_OFFERS} special tools or amplifiers`,
    );
  const offers: Offer[] = [];
  for (const o of input.offers) {
    if (offers.some((x) => same(x.entry, o.entry))) continue;
    if (round === "souvenir") {
      if (
        o.entry.kind === "souvenir" ||
        (o.entry.kind === "upgrade" && o.entry.key.startsWith("random_"))
      )
        offers.push({
          entry: o.entry,
          cost: 0,
          ...(o.effect ? { effect: o.effect } : {}),
        });
    } else {
      if (o.cost !== null && (!Number.isSafeInteger(o.cost) || o.cost < 0))
        throw Error("Invalid price");
      offers.push(isSpecialOffer(o.entry) ? { ...o, pinnable: false } : o);
    }
  }
  const catalog = Array.from(input.catalog ?? []);
  const s = situation({ ...input, catalog });
  const { targets, place } = targetPlan(input, s, offers, catalog);
  const meta: Pick<
    Plan,
    | "targets"
    | "placement"
    | "focus"
    | "alerts"
    | "evidence"
    | "route"
    | "intel"
  > = {
    targets,
    placement: place(),
    focus: s.focus,
    alerts: s.alerts,
    ...(s.matches ? { evidence: s.matches.evidence } : {}),
  };
  const ranked = offers
    .map((o) => assess(o, input, s, targets))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.cost ?? Infinity) - (b.cost ?? Infinity) ||
        a.entry.name.localeCompare(b.entry.name),
    );
  compareSouvenirs(input, s, ranked, catalog);
  for (const r of ranked) {
    if (
      isSpecialOffer(r.entry) &&
      r.score === 0 &&
      r.cost !== null &&
      r.cost <= gold &&
      input.goldKnown !== false
    ) {
      s.alerts.push(
        r.entry.name + " · " + format(r.cost) + " gold. " + r.reasons[0],
      );
    }
  }
  // The price shows an augment that Aegis could not read. A good one can change
  // the plan, so say which card to look at.
  const markup = shopMarkup(offers);
  if (round === "shop")
    for (const { entry, effect, cost } of offers) {
      const rarity =
        entry.kind === "item" ? partRarity(entry.key, cost, markup) : 0;
      if (!effect && rarity && rarity > 1)
        s.alerts.push(
          entry.name +
            " has " +
            (rarity === 2 ? "an " : "a ") +
            rarityNames[rarity].toLowerCase() +
            " augment I couldn’t read. Check it before you buy.",
        );
    }
  ranked.sort((a, b) => b.score - a.score);
  const strategy = buildRoute(input, s, ranked, catalog);
  if (strategy) meta.route = strategy.route;
  const intel = analyze(input, s, ranked);
  // Preserve the exact destination and loss warning even when the route
  // also recognized this offer as an upgrade for the opening souvenir.
  const swap = targets.find(
    (t) => t.action === "replace" && t.state === "ready" && t.offerId,
  );
  const replacement = swap && ranked.find((r) => eid(r.entry) === swap.offerId);
  if (replacement && swap) {
    replacement.reasons = [
      swap.call + ". " + swap.effect + ".",
      swap.reason,
      ...replacement.reasons.filter(
        (text) => !text.includes(swap.call) && text !== swap.reason,
      ),
    ];
  }
  if (round === "shop") followBuild(input, s, ranked, targets, strategy?.feeds);
  if (intel && s.build) {
    // Hunt for what the run is built on, not for other good augments.
    const { ability, held: count } = s.build;
    const fits = (r: { key: string; kind: string; label: string }) =>
      r.kind !== "ability" ||
      r.label.startsWith(ability + " · ") ||
      (count < 2 && !!s.opener?.description?.includes(r.label.split(" · ")[0]));
    const own = (r: { label: string }) =>
      Number(count > 1 && r.label.startsWith(ability + " · "));
    intel.chase = intel.chase.filter(fits).sort((a, b) => own(b) - own(a));
  }
  if (intel) {
    meta.intel = intel;
    strategy?.weighPins();
  }
  // One of these on the team early went with more wins, at equal gold. Aegis
  // can't see what teammates carry, so it is only a nudge, and never one
  // against a roll that feeds the first souvenir.
  if (
    round === "shop" &&
    fillsSlots(input.hero, input.stats?.level) &&
    !s.final &&
    input.context?.community !== false &&
    !ranked.some((r) => r.cost && r.score > 0 && strategy?.feeds(r))
  )
    for (const r of ranked)
      if (
        (shared.has(r.entry.key) || (r.entry.key === "pipe" && s.guard)) &&
        r.score >= 35
      ) {
        r.score += 6;
        r.reasons.push(
          "Helps the whole team. Skip it if a teammate already has one.",
        );
      }
  for (const r of ranked) r.gives = measure(r, input, s, markup);
  for (const r of ranked)
    r.strong = !!strategy && (strategy.great(r) || strategy.anchors(r));
  const planned =
    claimed === undefined
      ? undefined
      : lookAhead(input, s, strategy, ranked, claimed);
  ranked.sort((a, b) => b.score - a.score);
  if (round === "souvenir") {
    if (s.skill) s.alerts.push(s.skill);
    return {
      ...meta,
      ranked,
      picks: ranked.filter((r) => r.score > 0).slice(0, 1),
      remaining: gold,
      missing: 0,
    };
  }
  const missing = ranked.filter((o) => o.cost === null).length;
  // Hold the purchase decision until the full shop is priced. An omitted
  // price is not a free purchase and should never be read out as one.
  const empty = { ...meta, ranked, picks: [], remaining: gold, missing };
  if (missing || input.goldKnown === false) return empty;
  const activeParts = (entry: Entry) => {
    const parts = usedParts(entry, owned);
    return new Set(s.active.filter((a) => parts.has(a.key)).map((a) => a.key))
      .size;
  };
  const room = (entry: Entry) =>
    entry.kind !== "item" || s.active.length < 6 || activeParts(entry) > 0;
  if (s.active.length === 6 && s.opener) {
    const bonus = ranked.find(
      (r) =>
        r.entry.kind === "item" &&
        r.effect?.includes("·") &&
        readRoll(r.effect).upside > 0 &&
        norm(s.opener?.description ?? "").includes(
          norm(r.effect.split("·")[0]),
        ) &&
        r.cost! <= gold &&
        !room(r.entry),
    );
    if (bonus)
      s.alerts.push(
        bonus.entry.name +
          " · " +
          format(bonus.cost!) +
          " gold · " +
          bonus.effect +
          ". Check the socket before replacing equipped damage. Backpack effects are unconfirmed.",
      );
  }
  const target = !s.final
    ? ((planned?.hold && planned.hold.cost! > gold && room(planned.hold.entry)
        ? planned.hold
        : undefined) ??
      (strategy?.save && room(strategy.save.entry)
        ? strategy.save
        : undefined) ??
      ranked.find(
        (r) =>
          r.entry.key !== lifeKey &&
          !isSpecialOffer(r.entry) &&
          // Limited time offers are gone by the next shop.
          r.pinnable !== false &&
          r.score >= 58 &&
          r.cost! > gold &&
          reachable(r.cost!, input, s.active.length) &&
          room(r.entry),
      ))
    : undefined;
  const life = ranked.find((o) => o.entry.key === lifeKey && o.score > 0);
  const protection =
    life && s.known && lives === 0 && (s.tank || s.boss) && !s.wait;
  if (protection && life.cost! > gold && !s.final) {
    strategy?.finish([], gold, room);
    return { ...empty, target: life };
  }
  // A displayed expensive upgrade may still be worth building toward. Check
  // direct ingredients, prices and slot space before recommending a part.
  if (!s.final)
    for (const r of ranked) {
      if (
        r.entry.kind !== "item" ||
        r.score <= 0 ||
        r.cost! > gold ||
        penaltyOnly(r)
      )
        continue;
      const route = ranked.find(
        (p) =>
          p.entry.kind === "item" &&
          p.pinnable !== false &&
          p.cost! > gold &&
          p.score >= 58 &&
          (recipes[p.entry.key] ?? []).some((parts) =>
            parts.includes(r.entry.key),
          ),
      );
      if (route && r.entry.key !== "black_king_bar") {
        r.score = Math.min(
          98,
          Math.max(r.score, Math.min(route.score - 4, 65)),
        );
        if (!r.reasons.some((t) => t.includes(route.entry.name)))
          r.reasons.unshift("Build toward " + route.entry.name + ".");
      }
    }
  // A compatible completed item gets priority over individual ingredients
  // when a scarce slot is at stake. Components with their own valuable rolls
  // can still win. This never supplies or infers the displayed price.
  for (const product of ranked) {
    if (
      product.entry.kind !== "item" ||
      product.score < 45 ||
      penaltyOnly(product) ||
      product.cost! > gold
    )
      continue;
    const ingredients = ranked.filter(
      (r) =>
        r.entry.kind === "item" &&
        r.score > 0 &&
        components(product.entry.key).has(r.entry.key),
    );
    if (ingredients.length >= 2 && s.active.length >= 5) {
      product.score = Math.min(100, product.score + 12);
      product.reasons.unshift(
        "Finish the item in one slot instead of carrying separate ingredients.",
      );
    }
  }
  // With six slots taken, combining two equipped parts opens one. That is worth
  // the price when a strong item is only waiting for a slot.
  const opens = new Set<Ranked>();
  if (s.active.length >= 6)
    for (const product of ranked) {
      if (product.entry.kind !== "item" || product.score < 35) continue;
      const parts = usedParts(product.entry, owned);
      if (s.active.filter((x) => parts.has(x.key)).length < 2) continue;
      const waiting = ranked.find(
        (r) =>
          r.entry.kind === "item" &&
          r.score >= 70 &&
          r.reasons.some((t) => t.startsWith("Needs an active slot")) &&
          product.cost! + r.cost! <= gold &&
          !components(product.entry.key).has(r.entry.key) &&
          !components(r.entry.key).has(product.entry.key),
      );
      if (!waiting) continue;
      opens.add(product);
      product.score = Math.max(product.score, 70);
      product.reasons.unshift("Opens a slot for " + waiting.entry.name + ".");
    }
  ranked.sort((a, b) => b.score - a.score);
  const candidates = ranked.filter(
    (r) =>
      r.entry.key !== lifeKey &&
      r.cost! <= gold &&
      r.score >= (r.cost === 0 ? 1 : 42) &&
      !planned?.skip.has(r),
  );
  const used = candidates.map((o) => usedParts(o.entry, owned));
  // Reserve a real socket for each loose purchase. Track confirmed capacity
  // only when every active item is accounted for. A swap reuses a socket.
  const gear = s.active.filter((x) => !isInventoryOnly(x));
  const inventory = gear.map((item) =>
    input.inventory?.find(
      (r) =>
        r.host === eid(item) &&
        (!input.positions || input.positions[r.slot] === r.host),
    ),
  );
  const capacity =
    gear.length && inventory.every(Boolean)
      ? inventory.reduce(
          (n, r) =>
            n +
            (r && !input.context?.fullSockets?.includes(r.host) ? r.empty : 0),
          0,
        )
      : Infinity;
  const destination = candidates.map(({ entry }) =>
    targets.find(
      (t) =>
        t.state === "ready" &&
        (t.action === targetAction(entry.key) || t.offerId === eid(entry)),
    ),
  );
  const spaces = candidates.map(({ entry: e }, i) =>
    destination[i]?.action === "replace"
      ? 0
      : Number(
          e.kind === "ability" ||
            (e.kind === "upgrade" &&
              (e.key.startsWith("relic_") ||
                [
                  "tool_duplicator",
                  "support_all",
                  "item_stats",
                  "item_active",
                ].includes(e.key))),
        ),
  );
  const consumes = (i: number, j: number) => {
    const host = destination[i]?.host;
    return host && gear.some((e) => eid(e) === host && used[j].has(e.key));
  };
  const blocked = candidates.map(({ entry: a }, i) =>
    candidates.reduce((mask, { entry: b }, j) => {
      if (i === j) return mask;
      if (consumes(i, j) || consumes(j, i)) return mask | (1 << j);
      if (isSpecialOffer(a) && isSpecialOffer(b)) return mask | (1 << j);
      if (boots.has(a.name) && boots.has(b.name)) return mask | (1 << j);
      if (
        (a.name === "Nothl Spear" && b.name === "Gorgon's Gem") ||
        (b.name === "Nothl Spear" && a.name === "Gorgon's Gem")
      )
        return mask | (1 << j);
      if (a.kind !== "item" || b.kind !== "item") return mask;
      if (
        components(a.key).has(b.key) ||
        components(b.key).has(a.key) ||
        [...used[i]].some((p) => used[j].has(p))
      )
        return mask | (1 << j);
      return mask;
    }, 0),
  );

  // Score each additional life against the same item combinations, at its
  // own marginal value. Prices are per copy. A zero price still respects
  // the three-heart cap. Unknown lives cannot trigger automatic spending.
  const value = (score: number, cost: number) =>
    Math.max(0, score - 35) ** 2 - (cost / Math.max(gold, 1)) * 420;
  const utility = candidates.map((r, i) => {
    // The plan for the whole run comes first. Other buys use what it leaves.
    if (planned?.buy.has(r)) return 9000;
    let v = value(r.score, r.cost!) + (strategy?.utility(r) ?? 0);
    if (
      target &&
      target.score > r.score + 12 &&
      !components(target.entry.key).has(r.entry.key)
    )
      v -= 250;
    // Without a winning record or a tie to the first souvenir, an augment
    // should not eat much of the gold or the last open socket.
    if (
      (r.entry.kind === "ability" || r.entry.key === "item_active") &&
      !s.final &&
      strategy &&
      !strategy.feeds(r) &&
      !r.onBuild &&
      intel &&
      (r.intel?.lift ?? r.intel?.bonus ?? 0) <= 0 &&
      (r.cost! > gold * 0.2 || capacity <= 1)
    )
      return r.cost === 0 ? 1 : 0;
    if (
      aimless(input, s, strategy, r) &&
      !(target && components(target.entry.key).has(r.entry.key))
    )
      return 0;
    // Keep the gold and the slot when a part leads nowhere for this hero.
    if (
      strategy?.idle(r) &&
      r.score < 78 &&
      !used[i].size &&
      !(s.guard && resistance.has(r.entry.name)) &&
      !(target && components(target.entry.key).has(r.entry.key))
    )
      return r.cost === 0 ? 1 : 0;
    if (r.entry.kind === "item") {
      if (target && components(target.entry.key).has(r.entry.key)) v += 220;
      // Do not buy an inferior part just because it pairs with other cheap gear.
      if (
        candidates.some(
          (p) =>
            p.entry.kind === "item" &&
            p.score >= r.score - 5 &&
            components(p.entry.key).has(r.entry.key),
        )
      )
        v *= 0.34;
      if (used[i].size) v += 135;
    }
    return r.cost === 0 ? Math.max(1, v) : v;
  });
  const coreMask = candidates.reduce(
    (mask, r, i) => (strategy?.isCore(r) ? mask | (1 << i) : mask),
    0,
  );
  const extraCost = candidates.map((r) =>
    opens.has(r) ? 0 : (strategy?.extraCost(r) ?? 0),
  );
  const deltas = candidates.map((r, i) =>
    r.entry.kind !== "item" ? 0 : 1 - activeParts(r.entry),
  );
  let best = 0,
    remaining = gold,
    bestScore = -Infinity,
    count = 0;
  function search(
    start: number,
    budget: number,
    mask: number,
    n: number,
    total: number,
    slotsLeft: number,
    hearts: number,
    socketsLeft = capacity,
  ) {
    if (
      slotsLeft >= 0 &&
      (total > bestScore || (total === bestScore && budget > remaining))
    ) {
      bestScore = total;
      best = mask;
      remaining = budget;
      count = hearts;
    }
    for (let i = start; i < candidates.length; i++) {
      if (
        mask & blocked[i] ||
        candidates[i].cost! > budget ||
        utility[i] <= 0 ||
        spaces[i] > socketsLeft
      )
        continue;
      const gain = utility[i] - (mask & coreMask ? extraCost[i] : 0);
      if (gain <= 0) continue;
      search(
        i + 1,
        budget - candidates[i].cost!,
        mask | (1 << i),
        n + 1,
        total + gain / (1 + 0.45 * n),
        slotsLeft - deltas[i],
        hearts,
        socketsLeft - spaces[i],
      );
    }
  }
  const cap = life ? Math.max(0, 3 - lives) : 0;
  // One revive protects the run. Another should not put Eul’s out of reach.
  const eul = ranked.find(
    (r) => r.entry.key === "cyclone" && r.score > 0 && room(r.entry),
  );
  const escape = !s.final && eul;
  let lifeValue = 0;
  for (let q = 0; q <= cap; q++) {
    const bill = q * (life?.cost ?? 0);
    if (bill > gold) break;
    if (q > 0 && life?.cost !== 0 && (s.wait || (s.early && lives + q > 1)))
      break;
    // More shops follow, so back up one life at a time, or two from none before
    // a boss, and stop at two. A frontline hero about to fight a boss, or with
    // plenty of gold near the final one, may hold more. So may the last shop.
    if (
      !s.final &&
      !(s.tank && s.phase === "boss") &&
      (q > (s.phase === "boss" || (s.tank && s.phase === "approach") ? 2 : 1) ||
        (q > 0 &&
          lives + q > 2 &&
          !(s.tank && s.phase === "approach" && gold >= life!.cost! * 6)))
    )
      break;
    if (
      escape &&
      q > (lives ? 0 : 1) &&
      escape.cost! > gold - bill &&
      (gold - (lives ? 0 : life!.cost!)) * 3 >= escape.cost!
    )
      break;
    if (q > 0) {
      const h = heart(lives + q - 1, s);
      if (h.score < 42 && life?.cost !== 0) break;
      const marginal = value(h.score, life!.cost!);
      if (marginal <= 0 && life!.cost !== 0) break;
      lifeValue += Math.max(1, marginal) / (1 + (q - 1) * 0.45);
    }
    if (!q && protection && life!.cost! <= gold) continue;
    // In 84,936 real round 15 games, leaving the last shop with one life won
    // about 5 points less often than with two, at equal wealth. Before that
    // shop a second life made no difference. Eul’s against it was too close.
    if (
      s.final &&
      s.known &&
      life?.cost != null &&
      lives + q < 2 &&
      bill + life.cost <= gold &&
      !(eul && eul.cost! <= gold - bill)
    )
      continue;
    search(0, gold - bill, 0, 0, lifeValue, 6 - s.active.length, q);
  }
  const picks = candidates.filter((_, i) => best & (1 << i));
  for (const pick of picks) {
    const m = s.matches;
    if (!m || pick.entry.kind !== "item") continue;
    const goal = m.stats.has(pick.entry.name)
      ? pick.entry.name
      : m.parts.get(pick.entry.key);
    if (
      !goal ||
      !m.stats.has(goal) ||
      (!m.stats.has(pick.entry.name) && s.near)
    )
      continue;
    const alert = m.evidence.notes.find((t) =>
      t.startsWith("Consider leaving a socket on " + goal + " "),
    );
    if (alert && !s.alerts.includes(alert)) s.alerts.push(alert);
  }
  const buysCyclone = picks.some(
    (r) => r.entry.key === "cyclone" && !room(r.entry),
  );
  if (buysCyclone) {
    const freeSpace = picks.find((r) => activeParts(r.entry) > 1);
    const i = s.alerts.findIndex((a) => a.startsWith("Eul’s"));
    if (i >= 0 && freeSpace)
      s.alerts[i] =
        "Finish " + freeSpace.entry.name + " to open an active slot for Eul’s.";
  }
  // The finished item brings the same augments as its parts and works at once.
  // Prefer it whenever the plan already buys every part that is missing.
  for (const whole of candidates) {
    if (whole.entry.kind !== "item" || picks.includes(whole)) continue;
    const parts = finishedBy(whole.entry, picks, owned);
    if (!parts) continue;
    const spare = picks
      .filter((r) => !parts.includes(r) && r.score < whole.score)
      .sort((a, b) => a.score - b.score);
    let left = remaining + parts.reduce((n, r) => n + r.cost!, 0) - whole.cost!;
    const drop: Ranked[] = [];
    while (left < 0 && spare.length) {
      const r = spare.shift()!;
      drop.push(r);
      left += r.cost!;
    }
    if (left < 0) continue;
    for (const r of [...parts, ...drop]) picks.splice(picks.indexOf(r), 1);
    picks.push(whole);
    remaining = left;
    break;
  }
  // Say what a finished item brings along from the cards underneath it.
  for (const whole of picks) {
    const parts =
      whole.entry.kind === "item" && finishedBy(whole.entry, ranked, owned);
    const rolls = parts ? parts.filter((r) => r.effect) : [];
    if (rolls.length)
      whole.reasons.unshift(
        "Includes the " +
          (rolls.length > 1 ? "augments" : "augment") +
          " on " +
          rolls.map((r) => r.entry.name).join(" and ") +
          ".",
      );
  }
  // Upgrades that release slots precede new equipment.
  picks.sort(
    (a, b) =>
      Math.min(0, deltas[candidates.indexOf(a)]) -
        Math.min(0, deltas[candidates.indexOf(b)]) ||
      // An augment may go on an item bought in the same plan.
      Number(a.entry.kind !== "item") - Number(b.entry.kind !== "item"),
  );
  if (life && count) {
    life.quantity = count;
    if (count > 1)
      life.reasons.unshift(
        "Budget " +
          format(count * life.cost!) +
          " gold for " +
          count +
          " revives. Check the price after each purchase.",
      );
    if (lives === 0) picks.unshift(life);
    else picks.push(life);
  }
  // With six items equipped, a part of an unfinished target can still wait in
  // the backpack. It adds nothing until then, so never do this before a boss.
  if (
    s.active.length === 6 &&
    input.positions &&
    s.backpack.length < 3 &&
    !s.boss &&
    strategy
  ) {
    const goals = strategy.route.goals.filter((g) => g.state === "building");
    const part = ranked.find(
      (r) =>
        r.entry.kind === "item" &&
        r.score >= 58 &&
        r.cost! <= remaining &&
        !picks.includes(r) &&
        !room(r.entry) &&
        !penaltyOnly(r) &&
        !picks.some(
          (p) =>
            components(p.entry.key).has(r.entry.key) ||
            components(r.entry.key).has(p.entry.key),
        ) &&
        goals.some((g) => g.need.includes(r.entry.name)),
    );
    if (part) {
      part.park = goals.find((g) => g.need.includes(part.entry.name))!.name;
      part.reasons = part.reasons.filter(
        (t) => !t.startsWith("Needs an active slot"),
      );
      picks.push(part);
      remaining -= part.cost!;
    }
  }
  strategy?.finish(
    picks,
    remaining,
    (e) => room(e),
    target,
    planned?.hold,
    planned?.skip,
  );
  const way = strategy?.route;
  const saved =
    way?.pin ??
    way?.tracked ??
    (target ? { name: target.entry.name, cost: target.cost! } : undefined);
  const left = fillSlots(input, s, ranked, picks, remaining, strategy, saved);
  if (left < remaining) {
    if (way?.pin) way.pin.afterBuys += remaining - left;
    if (way?.tracked?.afterBuys !== undefined)
      way.tracked.afterBuys = Math.max(0, way.tracked.cost - left);
    if (way?.reserve) {
      const keep = way.pin ?? way.tracked;
      way.reserve.gold = Math.min(left, way.reserve.gold);
      if (keep?.afterBuys)
        way.reserve.reason =
          "Still need " +
          format(keep.afterBuys) +
          " at this price. Recheck the next shop.";
    }
    remaining = left;
  }
  // Say why a cheap item is worth its slot before any general remark.
  if (fillsSlots(input.hero, input.stats?.level) && strategy)
    for (const r of picks) {
      if (r.fills || r.entry.kind !== "item" || !r.cost || r.cost > FILL_PRICE)
        continue;
      if (r.entry.key === lifeKey || isInventoryOnly(r.entry)) continue;
      const told = r.reasons.some((t) => /^(?:Build toward|Finish)/.test(t));
      const why = cheapCase(
        input,
        s,
        strategy,
        r,
        s.active.map((e) => e.key),
      )?.why.filter((t) => !(told && t.startsWith("Builds into")));
      if (why?.length) r.reasons = [...why, ...r.reasons];
    }
  const consumed = new Set(
    picks.flatMap((r) => [...usedParts(r.entry, owned)]),
  );
  if (picks.length && !input.incoming) {
    // Plan a separate socket for every loose augment in the basket.
    const taken = new Set<string>();
    for (const pick of picks) {
      if (pick.entry.kind === "item") continue;
      const plan = place([pick], consumed);
      const spot = plan?.choices.find(
        (c) => !taken.has(c.host + ":" + c.index),
      );
      if (plan && spot) {
        taken.add(spot.host + ":" + spot.index);
        pick.socket = {
          name: spot.name,
          index: spot.index,
          ...(plan.state === "ready" ? {} : { check: true }),
        };
      } else if (
        pick.entry.key === "item_stats" ||
        pick.entry.key === "item_active"
      ) {
        // Without the card's effect there is no scored socket. Prefer an item
        // seen with space over the most common host.
        const host = statsHost(
          input,
          s,
          (e) =>
            (pick.entry.key !== "item_active" || pressed.has(e.key)) &&
            !consumed.has(e.key) &&
            (!input.inventory?.length ||
              input.inventory.some((r) => r.host === eid(e) && r.empty > 0)),
        );
        if (host)
          pick.socket = {
            name: host.name,
            ...(input.inventory?.length ? { open: true } : {}),
          };
      } else if (
        pick.entry.kind === "ability" ||
        pick.entry.key.startsWith("relic_")
      ) {
        // Nothing separates the open sockets. Still name one that is free.
        const free = (r: SocketItem) =>
          r.empty - [...taken].filter((t) => t.startsWith(r.host + ":")).length;
        const host = (input.inventory ?? [])
          .filter((r) => {
            const e = s.active.find((x) => eid(x) === r.host);
            return (
              e &&
              !isInventoryOnly(e) &&
              !consumed.has(e.key) &&
              !input.context?.fullSockets?.includes(r.host) &&
              free(r) > 0
            );
          })
          .sort((a, b) => free(b) - free(a) || a.slot - b.slot)[0];
        if (host) {
          taken.add(host.host + ":any" + taken.size);
          pick.socket = { name: host.name, open: true };
        } else {
          // The only open socket is on a part of something this plan finishes.
          const whole = picks.find(
            (p) =>
              p.entry.kind === "item" &&
              (input.inventory ?? []).some(
                (r) =>
                  free(r) > 0 &&
                  usedParts(p.entry, owned).has(r.host.split("/").at(-1)!),
              ),
          );
          if (whole) pick.socket = { name: whole.entry.name };
        }
      }
    }
    meta.placement = place(picks, consumed);
  }
  const holdReason =
    !picks.length && !target && s.active.length >= 6
      ? s.need === "damage" || s.need === "boss"
        ? "Keep your six active items. Look for a damage upgrade that uses an existing slot or strengthens your opening souvenir."
        : "Six slots are occupied. Look for a compatible upgrade or confirm which item you can replace."
      : undefined;
  return {
    ...meta,
    ranked,
    picks,
    consumed: [...consumed],
    equipped: s.active.length,
    unseen: s.active
      .filter(
        (e) =>
          !isInventoryOnly(e) &&
          !consumed.has(e.key) &&
          !input.inventory?.some((r) => r.host === eid(e)),
      )
      .map((e) => e.name),
    remaining,
    missing,
    target,
    holdReason,
    lacks: statLine(input.hero, s.stats),
    skill: s.skill,
    livesWait: s.wait,
  };
}
