import type { Entry } from "./reference";
import type { Input, Ranked, Situation, Offer } from "./shop";
import { fullRecipes } from "./recipes.ts";
import { eid } from "./context.ts";
import {
  boots,
  heroTargets,
  isInventoryOnly,
  traitsOf,
  rate,
} from "./strategy.ts";
import { antiqueLift, bestAntiques, itemLift } from "./item-lift.ts";
import {
  abilityFit,
  shopFit,
  buildStep,
  endGear,
  endShare,
} from "./build-path.ts";

export type Pin = {
  id: string;
  name: string;
  cost: number;
  effect: string;
  reason: string;
  shortfall: number;
  afterBuys: number;
  caution?: string;
  parent?: string;
  parentId?: string;
};
export type Goal = {
  name: string;
  hits: number;
  state: "equipped" | "backpack" | "building" | "target";
  have: string[];
  need: string[];
  socket?: string;
  alternative?: string;
};
export type Route = {
  opener: string;
  focus: string;
  matches: number;
  goals: Goal[];
  next: string;
  notes: string[];
  pin?: Pin;
  tracked?: Pin;
  reserve?: { name: string; gold: number; reason: string };
};

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const mentions = (text: string, name: string) =>
  words(name).length >= 3 && words(text).includes(words(name));
const amount = (n: number) => n.toLocaleString("en-US");

// Only score visible, signed values. Names alone can identify the ability,
// but they cannot establish that its modifier is beneficial.
export function readRoll(text: string) {
  let upside = 0,
    downside = 0,
    uncertain = false;
  const body = text.split("·").at(-1) ?? "";
  for (const part of body.replaceAll("−", "-").split(/[/,;|]/)) {
    // Accept typed "+90 damage" as well as the HUD’s "Damage +90".
    const normalized = part.replace(
      /([+-]\s*\d+(?:\.\d+)?%?)\s+([^\d+-]+)$/,
      "$2 $1",
    );
    const field = normalized.match(
      /^(.+?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%?\s*$/,
    );
    if (!field || !Number(field[3])) {
      uncertain = true;
      continue;
    }
    const key = field[1].toLowerCase(),
      n = Number(field[3]);
    // Some penalties are labelled "Mana" with no "cost".
    const lower =
      /cooldown|mana cost|health cost|item cost|cast point|charge restore|damage taken/.test(
        key,
      ) && !/reduction/.test(key);
    if (
      !lower &&
      !/damage|chance|speed|bounce|count|levels?$|target|radius|duration|area|range|stacks?|attack|bonus|multiplier|healing|health|mana|strength|agility|intelligence|stats|armor|resistance|lifesteal|regen|charges|projectiles|instances|distance|reduction/.test(
        key,
      )
    ) {
      uncertain = true;
      continue;
    }
    if (lower !== (field[2] === "-")) {
      downside++;
      continue;
    }
    upside += /bounce|count|targets|charges|instances/.test(key)
      ? Math.min(4, n + 1)
      : /damage|chance|attack speed|cooldown/.test(key)
        ? 2
        : 1;
  }
  return { upside, downside, uncertain };
}

export function penaltyOnly(r: Offer) {
  if (!r.effect) return false;
  const { upside, downside } = readRoll(r.effect);
  return downside > 0 && !upside;
}

/** Items this far towards wins in public games become goals. */
const winning = 0.1;

/** Rarely part of how winners build this hero. */
export const strange = -0.4;
/** Gold a run usually earns before its next shop, early, midway and late. */
const income = [1200, 2200, 3200];
/** A price worth saving for. Early on, gold does more as cheap strength now. */
export const reachable = (cost: number, input: Input, items: number) =>
  cost <= input.gold + income[buildStep(items)];

type Step = { goal: Goal; item: Entry; parts: Set<string>; weight: number };
function goalsFor(input: Input, s: Situation, all: Entry[], opener: Entry) {
  const items = [
    ...all.filter((e) => e.kind === "item" && e.collection === "dota"),
    ...all.filter((e) => e.kind === "item" && e.collection === "midway"),
  ];
  const keys = new Map(items.map((e) => [e.key, e])),
    names = new Map(items.map((e) => [e.name, e]));
  const nameOf = (key: string) =>
    keys.get(key)?.name ?? key.replaceAll("_", " ");
  const held = [...s.active, ...s.backpack];
  const gear = s.matches?.gear;
  const defaults = heroTargets(input.hero);
  // What winners of this build finish with. It depends on the hero and the
  // build, not on today's cards, so the goals stay put from shop to shop.
  const ends = s.build ? endGear(input.hero, s.build).slice(0, 8) : [];
  const open = input.context?.community !== false;
  // An antique that wins for this hero at equal wealth is worth working toward,
  // and one that loses is not, however often rich runs end with it.
  const prized = open
    ? bestAntiques(input.hero)
        .filter((k) => !s.build || endShare(input.hero, k, s.build) > 0)
        // Glimmer Cape is a weak buy on the way, so nothing steers toward it.
        .filter((k) => !fullRecipes[k]?.some((p) => p.includes("glimmer_cape")))
        .slice(0, 3)
    : [];
  const proven = [
    ...ends.filter((k) => (antiqueLift(input.hero, k) ?? 0) > -2),
    ...prized,
  ].flatMap((k) => keys.get(k)?.name ?? []);
  const fallback = !gear?.size;
  const targets = [
    ...new Set([
      ...(gear?.keys() ?? (proven.length ? [] : defaults)),
      ...proven,
    ]),
  ];
  const steps: Step[] = [];
  // Show one viable recipe per goal, preferring invested components. A
  // missing subcomponent is never priced by subtracting its reference cost.
  for (const name of targets) {
    const item = names.get(name);
    if (!item || isInventoryOnly(item) || item.key === "black_king_bar")
      continue;
    const hits = gear?.get(name) ?? 0;
    const done = s.active.some((e) => e.key === item.key),
      packed = s.backpack.some((e) => e.key === item.key);
    const parts = new Set<string>(),
      have: string[] = [],
      need: string[] = [];
    const available = new Set(held.map((e) => e.key));
    const walk = (key: string, depth: number) => {
      if (available.delete(key)) {
        have.push(nameOf(key));
        return;
      }
      parts.add(key);
      const paths = fullRecipes[key] ?? [];
      const fit = (path: readonly string[]) =>
        path.reduce(
          (w, k) =>
            w +
            (available.has(k)
              ? 3
              : input.offers.some((o) => o.entry.key === k)
                ? 1
                : 0),
          0,
        );
      const chosen = [...paths].sort((a, b) => fit(b) - fit(a))[0];
      if (
        depth >= 4 ||
        !chosen ||
        (depth > 0 && !chosen.some((k) => available.has(k)))
      ) {
        if (depth) need.push(nameOf(key));
        return;
      }
      for (const k of chosen) walk(k, depth + 1);
    };
    if (!done && !packed) walk(item.key, 0);
    parts.delete(item.key);
    const goal: Goal = {
      name,
      hits,
      have,
      need,
      state: done
        ? "equipped"
        : packed
          ? "backpack"
          : have.length
            ? "building"
            : "target",
    };
    if (s.matches?.stats.has(name))
      goal.socket = input.context?.fullSockets?.includes(eid(item))
        ? "Sockets marked full. Use another active item."
        : "Leave room for Item Base Stats if a socket is available.";
    const synergy = traitsOf(item).filter((t) =>
      traitsOf(opener).includes(t),
    ).length;
    const weight =
      (hits / (s.matches?.evidence.count || 1)) * 60 +
      Math.min(have.length, 2) * 22 +
      (input.offers.some(
        (o) =>
          parts.has(o.entry.key) &&
          o.cost !== null &&
          o.cost <= input.gold &&
          !penaltyOnly(o),
      )
        ? 10
        : 0) +
      synergy * 4 +
      (open ? Math.max(0, antiqueLift(input.hero, item.key) ?? 0) * 3 : 0) +
      (s.build
        ? endShare(input.hero, item.key, s.build) * 70
        : defaults.includes(name)
          ? 4
          : 0) +
      rate(input.hero, item, s.activeBuild).score / 15;
    steps.push({ goal, item, parts, weight });
  }
  steps.sort((a, b) => b.weight - a.weight);
  // One copy of a shared component can fund only one recipe. Surface the
  // other finish as a branch instead of promising two uses for the item.
  const selected: Step[] = [];
  for (const step of steps) {
    const other = selected.find(
      (x) =>
        !x.goal.alternative &&
        (x.goal.have.some((k) => step.goal.have.includes(k)) ||
          step.goal.need.some((k) => x.goal.need.includes(k))),
    );
    if (other) other.goal.alternative = step.goal.name;
    else selected.push(step);
  }
  return {
    steps,
    goals: selected.map((t) => t.goal).slice(0, 6),
    fallback,
    names,
  };
}

type Roll = {
  row: Ranked;
  priority: number;
  reason: string;
  caution?: string;
  /** Feeds the first souvenir itself. */
  direct: boolean;
};
export function buildRoute(
  input: Input,
  s: Situation,
  ranked: Ranked[],
  catalog: Entry[],
) {
  if (!s.opener) return;
  const opener = s.opener;
  const description = opener.description ?? "";
  const skills = [
    ...new Set(
      [...catalog, ...ranked.map((r) => r.entry)]
        .filter(
          (e) =>
            e.kind === "ability" &&
            e.hero === input.hero &&
            mentions(description, e.name),
        )
        .map((e) => e.name),
    ),
  ];
  // A roll for an ability outside the build is a distraction, however good it
  // looks alone. The first souvenir's own abilities always count.
  const onBuild = (ability: string) => {
    if (!s.build || s.build.ability === ability) return true;
    if (skills.includes(ability) && !s.build.instead) return true;
    const key = catalog.find(
      (e) =>
        e.kind === "ability" && e.hero === input.hero && e.name === ability,
    )?.key;
    return !!key && (abilityFit(input.hero, s.build, key) ?? 0) >= 0.3;
  };
  const focus = s.build
    ? s.build.ability +
      " build. " +
      (s.build.held > 1 && s.build.instead
        ? "Following your augments."
        : "Put your augments there.")
    : skills.length
      ? "Chase " + skills.join(" and ") + " augments for " + opener.name + "."
      : description || s.focus;
  const { goals, steps, fallback, names } = goalsFor(input, s, catalog, opener);
  const matches = s.matches?.evidence.count ?? 0;
  const notes = [
    !matches
      ? (input.context?.community === false
          ? "Community guidance is off. "
          : "No repeated finish yet. ") +
        "Targets use the hero’s equipment priorities, public results and the opening souvenir."
      : "These are recurring finishes in matching builds. AEGIS estimates the order from your gear and the offers on screen.",
  ];
  const next =
    goals.find((g) => g.state === "building") ??
    goals.find((g) => g.state === "target");
  const critical = s.known && !input.lives && (s.tank || s.boss);
  const route: Route = {
    opener: opener.name,
    focus,
    goals,
    matches,
    notes,
    next: critical
      ? "Protect the first revive before investing in the build."
      : s.final
        ? "Last fight · spend for immediate impact and check sockets."
        : s.near
          ? "Check Eul’s, spell protection and your active slots before the boss."
          : next
            ? (next.have.length
                ? "Build from " +
                  next.have.join(" + ") +
                  " into " +
                  next.name +
                  ". "
                : "Aim for " + next.name + ". ") + focus
            : focus,
  };
  const aim = new Set<Ranked>();
  const strong: Roll[] = [];
  const attached = new Map<string, Roll[]>();
  const safe = !s.near && !s.tank && s.task !== "tank";
  // The first souvenir anchors a frontline build too. Its first revive is
  // reserved separately, and a boss still calls for defense first.
  const anchored = safe || (!s.near && !s.boss);
  const actions =
    input.round === "shop" &&
    input.goldKnown !== false &&
    ranked.every((o) => o.cost != null);
  const full =
    s.active.length > 0 &&
    s.active.every((e) => input.context?.fullSockets?.includes(eid(e)));
  const priority = (r: Ranked, floor: number, reason: string) => {
    if (r.score < floor) r.score = floor;
    if (r.effect && reason.includes(r.effect))
      r.reasons = r.reasons.filter((t) => !t.includes(r.effect!));
    r.reasons.unshift(reason.trim());
  };
  for (const r of ranked) {
    const e = r.entry;
    if (
      r.score <= 0 ||
      e.key === "black_king_bar" ||
      isInventoryOnly(e) ||
      penaltyOnly(r)
    )
      continue;
    const paths = steps.filter(
      (x) =>
        (x.goal.state === "target" || x.goal.state === "building") &&
        // Public results rank goals. They do not push a purchase by themselves.
        (x.goal.hits > 0 || fallback) &&
        (x.item.key === e.key || x.parts.has(e.key)),
    );
    const linked = paths.length > 0 && e.kind === "item";
    if (linked) {
      aim.add(r);
      if (
        !fallback &&
        safe &&
        actions &&
        paths.some((x) => x.parts.has(e.key))
      ) {
        const choices = paths.map((x) => x.goal.name);
        const reason =
          choices.length > 1
            ? e.name +
              " keeps " +
              choices.join(" or ") +
              " open. Choose one finish per copy."
            : "Build toward " +
              choices[0] +
              " from " +
              e.name +
              " · " +
              paths[0].goal.hits +
              "/" +
              matches +
              " builds.";
        priority(
          r,
          choices.length > 1 ? 83 : paths[0].goal.have.length ? 77 : 64,
          reason,
        );
      }
    }
    if (!r.effect || !actions) continue;
    const roll = readRoll(r.effect);
    if (!roll.upside) continue;
    const ability =
      e.kind === "ability"
        ? e.name
        : r.effect.includes("·")
          ? r.effect.split("·")[0].trim()
          : (catalog.find(
              (x) =>
                x.hero === input.hero &&
                x.kind === "ability" &&
                words(r.effect!).startsWith(words(x.name)),
            )?.name ?? "");
    const source = e.kind === "upgrade" && e.key === "relic_" + opener.key;
    const direct =
      source ||
      (!!ability &&
        (ability === opener.name || mentions(description, ability)));
    const invested =
      !!ability && input.augments?.some((a) => mentions(a, ability));
    const relevant =
      ability &&
      (skills.includes(ability) ||
        catalog.some(
          (x) =>
            x.hero === input.hero && x.kind === "ability" && x.name === ability,
        ));
    const kit =
      relevant &&
      !skills.length &&
      !roll.downside &&
      !roll.uncertain &&
      roll.upside >= 2;
    const wanted = !ability || onBuild(ability);
    const supported =
      direct ||
      (invested && wanted) ||
      (wanted && ((linked && relevant) || kit));
    if (!supported || (e.kind !== "item" && e.kind !== "ability" && !source))
      continue;
    const wide = /bounce|radius|targets/i.test(r.effect);
    const reason = direct
      ? source
        ? "Strengthens " + opener.name + "."
        : ability === opener.name
          ? "Strengthens your first souvenir."
          : ability + " scales with " + opener.name + "."
      : invested
        ? "Stacks with your recorded " + ability + " bonuses."
        : !linked
          ? "Improves " +
            ability +
            " for " +
            input.hero +
            ". Check how often you use it."
          : "Combines an ability bonus with progress toward " +
            paths[0].goal.name +
            ".";
    const caution = [
      roll.downside ? "Weigh the signed penalty before committing." : "",
      roll.uncertain ? "Check the unreadable modifier." : "",
      wide && s.boss ? "Extra targets may be scarce against a lone boss." : "",
    ]
      .filter(Boolean)
      .join(" ");
    const priorityValue =
      (direct ? 50 : invested ? 34 : 23) +
      Math.min(roll.upside, 5) * 6 +
      (linked ? 6 : 0) +
      (invested ? 4 : 0) -
      roll.downside * 12 -
      (roll.uncertain ? 5 : 0) -
      (wide && s.boss ? 10 : 0);
    if (priorityValue < 32 || roll.upside <= roll.downside) continue;
    const info = { row: r, priority: priorityValue, reason, caution, direct };
    if (!full || e.kind === "item") strong.push(info);
    if (r.parent && direct && !roll.uncertain) {
      const group = attached.get(r.parent) ?? [];
      group.push(info);
      attached.set(r.parent, group);
    }
    if (direct && anchored && !(wide && s.boss)) {
      priority(
        r,
        Math.min(
          96,
          (roll.uncertain ? 36 : 48) + Math.round(priorityValue * 0.59),
        ),
        r.effect + ". " + reason + " " + caution,
      );
    }
  }

  // Only pair components on the same observed card. Separate invoices
  // never stand in for the displayed parent price or guarantee transfer.
  for (const [name, rolls] of attached) {
    const parent = ranked.find(
      (r) =>
        r.entry.kind === "item" &&
        r.entry.name === name &&
        r.score > 0 &&
        r.cost != null,
    );
    if (
      !parent ||
      rolls.length < 2 ||
      !safe ||
      !fullRecipes[parent.entry.key]?.some((path) =>
        rolls.every((x) => path.includes(x.row.entry.key)),
      )
    )
      continue;
    priority(
      parent,
      96,
      "Check that both " +
        opener.name +
        " bonuses carry over from " +
        rolls.map((x) => x.row.entry.name).join(" and ") +
        " before combining.",
    );
    aim.add(parent);
  }
  strong.sort((a, b) => b.priority - a.priority || a.row.cost! - b.row.cost!);
  const tracked = input.pin;
  const quote = (r: Offer) =>
    r.effect ??
    (r.entry.key === "cyclone"
      ? "Escape from danger"
      : (itemLift(input.hero, r.entry.key) ?? 0) >= winning
        ? "Winning item for " + input.hero
        : "");
  const matchesPin = (p: Pin, r: Offer) =>
    eid(r.entry) === p.id &&
    quote(r) === p.effect &&
    r.parent === p.parent &&
    r.cost === p.cost;
  const current = tracked && ranked.find((r) => eid(r.entry) === tracked.id);
  const confirmed = tracked && current && matchesPin(tracked, current);
  if (tracked && input.goldKnown !== false && !s.final) {
    const shortfall = Math.max(0, tracked.cost - input.gold);
    route.tracked = { ...tracked, shortfall, afterBuys: shortfall };
    if (current && !confirmed)
      notes.push(
        "The tracked card changed. Recheck the roll and its price in Dota.",
      );
  }
  if (
    confirmed &&
    current &&
    actions &&
    current.score > 0 &&
    safe &&
    strong.some((x) => x.row === current)
  ) {
    priority(current, 95, "Your tracked price and augment are visible again.");
  }
  const items = s.active.length;
  const fits = (r: Ranked) =>
    shopFit(
      input.hero,
      { key: r.entry.key, cost: r.cost },
      input.gold,
      items,
      s.build,
    );
  const odd = (r: Ranked) =>
    r.entry.kind === "item" && !!s.build && (fits(r) ?? 0) <= strange;
  const pinOptions = strong.filter(
    ({ row: r, direct }) =>
      r.pinnable !== false &&
      r.cost! > 0 &&
      (direct || !odd(r)) &&
      reachable(r.cost!, input, items),
  );
  const mayPin = actions && !s.final;
  // An augment for the build that was already pinned. The next shop would
  // replace it if the pin moved on, so it comes before saving for Eul's.
  const pledged = strong
    .filter(
      ({ row: r }) =>
        r.score > 0 &&
        r.pinnable !== false &&
        !!r.cost &&
        ((confirmed && r === current) || input.kept?.includes(eid(r.entry))),
    )
    .map((x) => x.row);
  for (const option of pinOptions)
    if (pledged.includes(option.row)) option.priority += 300;
  // Eul's is worth holding a pin for, most of all before a boss.
  const escape = ranked.find((r) => r.entry.key === "cyclone" && r.score > 0);
  if (escape?.cost && escape.pinnable !== false)
    pinOptions.push({
      row: escape,
      priority: s.boss ? 200 : 60,
      reason: "Eul’s is a high priority for escaping danger.",
      caution: "",
      direct: false,
    });
  function weighPins() {
    for (const r of ranked) {
      const intel = r.intel;
      if (!intel?.bonus || r.pinnable === false || !r.cost || penaltyOnly(r))
        continue;
      const skill =
        r.entry.kind === "ability"
          ? r.entry.name
          : r.effect?.includes(" · ") && r.effect.split(" · ")[0];
      if (skill && !onBuild(skill)) continue;
      const option = pinOptions.find((x) => x.row === r);
      if (option) {
        option.priority += intel.bonus * 2;
        option.reason += " " + intel.reason;
      } else if (
        intel.bonus >= 4 &&
        r.score >= 48 &&
        (r.entry.kind === "item" || (r.entry.kind === "ability" && !full)) &&
        r.effect &&
        readRoll(r.effect).upside
      ) {
        const extra = {
          row: r,
          priority: 24 + intel.bonus * 3,
          reason: intel.reason,
          caution: "Verify the roll and available socket before spending.",
          direct: false,
        };
        pinOptions.push(extra);
        // Eligibility to save a roll doesn't grant an extra purchase bonus.
        // A deliberate, still-matching tracked pin is a commitment.
        if (confirmed && current === r && safe && actions) {
          strong.push(extra);
          priority(r, 95, "Your tracked price and augment are visible again.");
        }
      }
    }
    pinOptions.sort(
      (a, b) => b.priority - a.priority || a.row.cost! - b.row.cost!,
    );
  }
  // The pin costs no gold but it takes a card in the next shop. With nothing
  // better to hold, keep a winning upgrade of gear you have, if it is in reach.
  const mine = new Set([...s.active, ...s.backpack].map((e) => e.key));
  const spare = ranked
    .filter(
      (r) =>
        r.entry.kind === "item" &&
        r.pinnable !== false &&
        r.cost! > input.gold &&
        r.cost! <= input.gold * 1.5 &&
        !!fullRecipes[r.entry.key]?.some((p) => p.some((k) => mine.has(k))) &&
        r.score >= 42 &&
        !penaltyOnly(r) &&
        (itemLift(input.hero, r.entry.key) ?? 0) >= winning,
    )
    .sort(
      (a, b) =>
        itemLift(input.hero, b.entry.key)! - itemLift(input.hero, a.entry.key)!,
    )[0];
  const save = () =>
    mayPin ? pinOptions.find((x) => x.row.cost! > input.gold)?.row : undefined;
  // A remembered quote is never an offer. It can reserve discretionary
  // gold, but cannot be bought blindly, or outweigh a boss or first life.
  const bank = () =>
    safe && !s.boss && actions && (save() || (tracked && !current));
  // Whether a roll feeds the first souvenir itself. Includes rolls too
  // unusual to rank, such as extra levels.
  function feeds(r: Ranked) {
    return (
      strong.some((x) => x.row === r && x.direct) ||
      (r.entry.kind === "ability" &&
        !penaltyOnly(r) &&
        mentions(description, r.entry.name))
    );
  }
  function isCore(r: Ranked) {
    return (
      feeds(r) ||
      aim.has(r) ||
      strong.some((x) => x.row === r) ||
      r.entry.key === "relic_" + opener.key ||
      r.entry.key === "cyclone"
    );
  }
  // Even if an extra item fits today's budget, it can spend tomorrow's
  // working capital and block the last slot. Protect an on-path purchase
  // from low-impact add-ons. Immediate survival calls bypass this rule.
  function extraCost(r: Ranked) {
    if (!safe || !actions || !next || isCore(r) || !r.cost || r.score >= 78)
      return 0;
    if (s.boss && (r.score >= 70 || r.entry.kind !== "item")) return 0;
    const scarce = s.active.length >= 5 && r.entry.kind === "item";
    return scarce ? 1400 : 840;
  }
  // Before a boss, do not spend an almost affordable Eul's on something else.
  const holding =
    mayPin &&
    s.boss &&
    !!escape?.cost &&
    (s.active.length < 6 ||
      s.active.some((e) =>
        fullRecipes.cyclone?.some((path) => path.includes(e.key)),
      )) &&
    escape.pinnable !== false &&
    escape.cost > input.gold &&
    input.gold * 4 >= escape.cost * 3;
  // A part or item with no use for this hero's goals. Gold and slots are
  // better kept for the next shop.
  /** A really good augment for this build: a clean roll that feeds the first
   * souvenir or adds to an ability already invested in. */
  function great(r: Ranked) {
    const roll = strong.find((x) => x.row === r);
    if (!roll || !r.effect) return false;
    const { downside, uncertain } = readRoll(r.effect);
    return !downside && !uncertain && roll.priority >= 40;
  }
  /** Winners of this build, or of this hero, often own it. */
  const proven = (r: Ranked) =>
    !!fullRecipes[r.entry.key] &&
    ((fits(r) ?? 0) > 0 || (itemLift(input.hero, r.entry.key) ?? 0) >= winning);
  /** The item this build wants that a part goes into, and what is already
   * there for it. */
  function into(
    key: string,
  ): { name: string; have: string[]; through?: string } | undefined {
    // A pinned item, or one worth pinning, comes before the usual finishes.
    for (const { row: r } of pinOptions) {
      // A part is pinned through the card it is shown on.
      const card = r.parent ? names.get(r.parent) : r.entry;
      if (
        card?.kind === "item" &&
        fullRecipes[card.key]?.some((p) => p.includes(key))
      )
        return { name: card.name, have: [] };
    }
    const step = steps.find(
      (x) =>
        (x.goal.state === "target" || x.goal.state === "building") &&
        x.parts.has(key),
    );
    if (step) return { name: step.goal.name, have: step.goal.have };
    // Antiques are built from finished items, so their parts sit deeper.
    for (const x of steps) {
      if (
        (x.goal.state !== "target" && x.goal.state !== "building") ||
        (antiqueLift(input.hero, x.item.key) ?? 0) < 2
      )
        continue;
      for (const part of x.parts)
        for (const path of fullRecipes[part] ?? [])
          for (const k of path)
            if (k === key || fullRecipes[k]?.some((p) => p.includes(key)))
              return {
                name: x.goal.name,
                have: [],
                through: catalog.find((e) => e.key === part)?.name,
              };
    }
    return undefined;
  }
  function idle(r: Ranked) {
    return (
      actions &&
      !s.final &&
      r.entry.kind === "item" &&
      !(r.effect && readRoll(r.effect).upside) &&
      // A first pair of boots is a cheap home for later augments.
      !boots.has(r.entry.name) &&
      !into(r.entry.key) &&
      !steps.some(
        (x) => x.item.key === r.entry.key || x.parts.has(r.entry.key),
      ) &&
      // Loose parts have no record. A finished item needs a clearly poor one.
      (s.build
        ? (fits(r) ?? -1) <= strange
        : (itemLift(input.hero, r.entry.key) ?? -1) <= -winning)
    );
  }
  function utility(r: Ranked) {
    // Extra targets do little against a lone boss, but the card was pinned for
    // the fights after it.
    if (mayPin && pledged.includes(r)) return 550;
    if (
      holding &&
      r.cost! * 10 > input.gold &&
      !fullRecipes.cyclone?.some((path) => path.includes(r.entry.key))
    )
      return -5000;
    if (!anchored || !actions) return 0;
    if (safe && aim.has(r) && !fallback) return 230;
    const roll = strong.find((x) => x.row === r);
    // Finishing an item brings the souvenir augment on its last part along.
    if (
      strong.some(
        (x) => x.direct && !!x.row.parent && x.row.parent === r.entry.name,
      )
    )
      return 550;
    // Extra targets do little against a lone boss.
    if (roll && s.boss && /bounce|radius|targets/i.test(r.effect ?? ""))
      return 0;
    if (roll && (safe || roll.direct))
      return readRoll(r.effect ?? "").uncertain ? 0 : 550;
    if (!safe) return 0;
    if (bank() && r.cost && r.score < 65 && r.entry.key !== "cyclone")
      return -1000;
    return 0;
  }
  function finish(
    picks: Ranked[],
    remaining: number,
    room: (e: Entry) => boolean,
    target?: Ranked,
    /** The card the look ahead over the rest of the run would keep. */
    planned?: Ranked,
    /** Cards it would rather leave. */
    skip?: Set<Ranked>,
  ) {
    if (!mayPin) return;
    const bought = (r: Ranked) =>
      picks.some((x) => x === r || (r.parent && x.entry.name === r.parent));
    const selected = pinOptions.find(
      ({ row: r }) =>
        r.cost! > remaining &&
        !bought(r) &&
        room(r.entry) &&
        !picks.some(
          (x) =>
            x.entry.kind === "item" &&
            r.entry.kind === "item" &&
            fullRecipes[x.entry.key]?.some((p) => p.includes(r.entry.key)),
        ),
    );
    const keepsake =
      !selected &&
      !route.tracked &&
      spare &&
      !bought(spare) &&
      !skip?.has(spare) &&
      room(spare.entry)
        ? {
            row: spare,
            reason:
              "It wins more often for " + input.hero + " in public games.",
            caution: "",
          }
        : undefined;
    if (route.tracked) {
      if (
        picks.some(
          (x) =>
            matchesPin(route.tracked!, x) ||
            x.entry.name === route.tracked?.parent,
        )
      ) {
        notes.push("Clear the tracked pin once you have bought the card.");
      } else
        route.tracked.afterBuys = Math.max(0, route.tracked.cost - remaining);
    }
    // Every other card is replaced by the next shop, so a goal needs the pin.
    const started = picks.reduce(
      (n, x) => n + (x.parent === target?.entry.name ? x.cost! : 0),
      0,
    );
    const goal =
      !selected &&
      !route.tracked &&
      target?.cost &&
      target.pinnable !== false &&
      target.entry.kind === "item" &&
      target.cost - started > remaining &&
      reachable(target.cost - started, { ...input, gold: remaining }, items) &&
      !bought(target) &&
      !skip?.has(target)
        ? {
            row: { ...target, cost: target.cost - started },
            reason: "The next shop replaces every card that isn’t pinned.",
            caution: "",
          }
        : undefined;
    const later =
      planned && !route.tracked && !bought(planned) && room(planned.entry)
        ? {
            row: planned,
            reason: "The coming shops look best with it.",
            caution: "",
          }
        : undefined;
    const held = selected ?? later ?? goal ?? keepsake;
    if (held) {
      const { row: r, reason, caution } = held;
      const parent = r.parent && names.get(r.parent);
      const shortfall = Math.max(0, r.cost! - input.gold);
      const timing = shortfall
        ? "Confirm the pin before leaving the shop."
        : "Pin before buying if you want this roll next time.";
      route.pin = {
        id: eid(r.entry),
        name: r.entry.name,
        cost: r.cost!,
        effect: quote(r),
        parent: r.parent,
        parentId: parent ? eid(parent) : undefined,
        shortfall,
        afterBuys: r.cost! - remaining,
        reason: reason + " " + timing,
        caution:
          [
            caution,
            !r.parent && r.entry.kind === "item"
              ? "Use the pin on the containing card if available."
              : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined,
      };
    }
    const keep = route.pin ?? (!current ? route.tracked : undefined);
    if (keep && remaining && !critical && !s.near) {
      route.reserve = {
        name: keep.name,
        gold: Math.min(remaining, keep.cost),
        reason: keep.afterBuys
          ? "Still need " +
            amount(keep.afterBuys) +
            " at this price. Recheck the next shop."
          : "Confirm the same offer before spending.",
      };
    }
    if (route.pin && !critical && !s.near)
      route.next =
        "Pin " +
        (route.pin.parent
          ? "the " + route.pin.parent + " card for " + route.pin.name
          : route.pin.name) +
        ". " +
        (next ? "Work toward " + next.name + "." : "Check the next shop.");
    else if (
      actions &&
      next &&
      !critical &&
      !s.near &&
      !s.boss &&
      !picks.length &&
      !route.reserve
    ) {
      const visible = ranked.find(
        (r) =>
          aim.has(r) &&
          r.pinnable !== false &&
          r.cost! > remaining &&
          room(r.entry),
      );
      if (visible && remaining)
        route.reserve = {
          name: visible.entry.name,
          gold: remaining,
          reason:
            "Short by " +
            amount(visible.cost! - remaining) +
            " at this quote. Recheck the next shop.",
        };
    }
  }
  return {
    route,
    utility,
    finish,
    get save() {
      return save();
    },
    weighPins,
    extraCost,
    isCore,
    feeds,
    idle,
    great,
    /** Feeds the first souvenir, even with a small penalty or a number that
     * could not be read. */
    anchors: (r: Ranked) =>
      strong.some((x) => x.row === r && x.direct && x.priority >= 40),
    proven,
    into,
  };
}
