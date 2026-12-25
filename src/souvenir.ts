import type { Entry } from "./reference";
import type { Input, Ranked, Situation } from "./shop";
import { pairReason, traitsOf } from "./strategy.ts";
import { readRoll } from "./route.ts";
import { openerRecord } from "./hero-facts.ts";
import { buildAhead } from "./build-path.ts";

/** How a first souvenir did in public games and what the run looks like next. */
export type Opening = {
  rank: number;
  runs: number;
  rate: number;
  average: number;
  /** Enough games to trust the win rate. */
  solid: boolean;
  /** Made for this hero alone. */
  own: boolean;
  /** A shared souvenir placed below a hero one with a slightly lower rate. */
  passed?: boolean;
  ability?: string;
  /** What many winners built instead. */
  other?: string;
  augments: string[];
  gear: string[];
};
/** The same facts in short lines, for both screens. */
export function openingLines(o: Opening) {
  const percent = (n: number) => Math.round(100 * n) + "%";
  return [
    o.runs
      ? percent(o.rate) +
        " won in " +
        o.runs.toLocaleString("en-US") +
        " games" +
        (o.solid ? "" : ", too few to be sure")
      : "No public games yet",
    ...(o.ability
      ? [
          "Look for " +
            o.ability +
            " augments" +
            (o.augments.length ? ": " + o.augments.join(", ") : "") +
            (o.other ? ". Also strong: " + o.other : ""),
        ]
      : []),
    ...(o.passed
      ? ["Shared souvenir. Too close to pass up one made for your hero"]
      : []),
    ...(o.gear.length ? ["Build toward " + o.gear.join(", ")] : []),
  ];
}

// Compare an additional souvenir against the actual reward on this board.
// Keep this separate from the equipment planner and opening pick.
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const random = (e: Entry) =>
  e.kind === "upgrade" && e.key.startsWith("random_");
function linkage(a: Entry, b: Entry, skills: string[]) {
  const direct = pairReason(a.name, b.name);
  if (direct) return { strong: true, text: direct };
  const skill = skills.find(
    (n) =>
      n.length >= 5 &&
      [a, b].every((e) => norm(e.description ?? "").includes(norm(n))),
  );
  if (skill)
    return {
      strong: false,
      skill,
      text: a.name + " and " + b.name + " both use " + skill + ".",
    };
}

export function compareSouvenirs(
  input: Input,
  s: Situation,
  rows: Ranked[],
  catalog: Entry[],
) {
  if (input.round !== "souvenir") return;
  if (s.held.length) compareAdditional(input, s, rows, catalog);
  else compareOpening(input, rows, catalog);

  // A visible Crumpy penalty belongs to this choice, not to the unknown
  // future roll. Apply it after all synergy floors and caps. Keep the
  // signed cost in the first line so the phone and alternatives show it.
  for (const row of rows) {
    if (row.score <= 0) continue;
    const loss = row.effect && tradeoff(row.effect, input, s);
    if (!loss) {
      if (random(row.entry))
        row.reasons.push(
          "The effect and any penalty are unknown until you roll.",
        );
      continue;
    }
    row.score = Math.max(1, row.score - loss.points);
    const explanation = random(row.entry)
      ? "The augment effect is unknown until you roll."
      : loss.reason;
    row.reasons.unshift(
      row.effect + "." + (explanation ? " " + explanation : ""),
    );
  }
}

// The first souvenir decides most of the run, so real results outrank the
// general rules here. On newer public games the pick with the better record
// won more often than the rules' pick (docs/replay-data.md).
function compareOpening(input: Input, rows: Ranked[], catalog: Entry[]) {
  const book = input.book;
  if (
    !book ||
    input.context?.community === false ||
    (input.context?.difficulty ?? 5) !== 5 ||
    // Aegis may have joined late. A later reward also offers a random roll.
    input.context?.opener ||
    rows.some((r) => r.entry.kind !== "souvenir")
  )
    return;
  const open = rows.flatMap((row) => {
    const { pool, name } = row.entry;
    if (pool?.length && !pool.includes(input.hero)) return [];
    const record = openerRecord(book, input.hero, name);
    return record ? [{ row, own: pool?.length === 1, ...record }] : [];
  });
  // A hero's own souvenir comes first unless a general one is really good: at
  // least average for the hero, 3 points better, and by more than luck.
  const best = open
    .filter((o) => o.own)
    .reduce<(typeof open)[number] | undefined>(
      (m, o) => (!m || o.value > m.value ? o : m),
      undefined,
    );
  if (best) {
    const top = best.value;
    for (const o of open) {
      if (o.own) continue;
      const lead = o.value - top;
      const clear =
        o.value >= o.average &&
        lead >= 0.03 &&
        lead > Math.hypot(o.error, best.error);
      if (!clear) o.value = Math.min(o.value - 0.03, top - 0.001);
    }
  }
  const percent = (n: number) => Math.round(100 * n) + "%";
  for (const { row, runs, rate, average, value, solid } of open) {
    // 50 is this hero's average. Half a point of win rate moves it by one.
    row.score = Math.max(
      26,
      Math.min(99, Math.round((50 + (value - average) * 200) * 10) / 10),
    );
    row.reasons.unshift(
      !runs
        ? "No public games with this first souvenir yet."
        : (solid ? "" : "Few games, so less certain. ") +
            "Won " +
            percent(rate) +
            " of " +
            runs.toLocaleString("en-US") +
            " public games. " +
            input.hero +
            " averages " +
            percent(average) +
            ".",
    );
  }
  open.sort((a, b) => b.value - a.value);
  const labels = new Map(
    book.cohorts
      .filter((c) => c.hero === input.hero)
      .flatMap((c) => c.rolls.map((r) => [r.key, r.label] as const)),
  );
  const names = new Map(
    catalog.filter((e) => e.kind === "item").map((e) => [e.key, e.name]),
  );
  open.forEach(({ row, runs, rate, average, solid, own }, i) => {
    const ahead = buildAhead(input.hero, row.entry.name, labels);
    row.opening = {
      rank: i + 1,
      runs,
      rate,
      average,
      solid,
      own,
      ...(!own && open.slice(0, i).some((o) => o.own && o.rate < rate)
        ? { passed: true }
        : {}),
      ...(ahead ? { ability: ahead.ability } : {}),
      ...(ahead?.other ? { other: ahead.other } : {}),
      augments: ahead?.augments ?? [],
      gear: ahead?.gear.flatMap((k) => names.get(k) ?? []) ?? [],
    };
  });
  // With few games behind the leader, a wider gap can still be luck.
  const near = open.length > 1 && open[0].value - open[1].value;
  if (near !== false && near < (open[0].solid ? 0.03 : 0.06)) {
    const { row, own, runs, rate } = open[1];
    open[0].row.reasons.splice(
      1,
      0,
      "Close call with " +
        row.entry.name +
        (own && runs
          ? ", " +
            input.hero +
            "’s own, which won " +
            percent(rate) +
            " of " +
            runs.toLocaleString("en-US") +
            ". Take it if you prefer that build."
          : "."),
    );
  }
}

function tradeoff(text: string, input: Input, s: Situation) {
  const field =
    /^(max health|health|strength|all stats|agility|intelligence|max mana|mana|attack speed|base attack damage|movement speed|damage|spell amplification|shop item cost) ([+−-])(\d+(?:\.\d+)?)(%?)$/i.exec(
      text.trim(),
    );
  if (!field) return;
  const stat = field[1].toLowerCase(),
    amount = Number(field[3]);
  if (!(amount > 0) || (stat === "shop item cost") !== (field[2] === "+"))
    return;
  // Ranking weights, not estimates of damage or survival percentages.
  let weight = 1,
    reason = "";
  if (["max health", "health", "strength", "all stats"].includes(stat)) {
    const exposed = s.known && input.lives === 0;
    const frontline = s.tank || s.task === "tank";
    weight += Number(frontline) + Number(exposed) + 0.5 * Number(s.boss);
    if (stat.endsWith("health") && !field[4]) weight /= 25;
    if (stat === "all stats") weight += 1;
    if (exposed) reason = "You have no spare lives to cover this loss.";
    else if (frontline) reason = "This cuts your frontline durability.";
  } else if (
    ["intelligence", "max mana", "mana", "spell amplification"].includes(stat)
  ) {
    if (s.opener && traitsOf(s.opener).includes("spell")) {
      weight += 0.5;
      reason = "Your opener relies on spells.";
    }
    if (stat.endsWith("mana") && !field[4]) weight /= 15;
  } else if (stat === "shop item cost") {
    weight = s.final ? 0 : s.near ? 0.5 : 2;
  } else if (stat !== "movement speed") {
    if (
      s.task === "damage" ||
      s.task === "boss" ||
      (s.opener && traitsOf(s.opener).includes("onHit"))
    ) {
      weight += 0.5;
      reason = "This hurts sustained attacks.";
    }
  }
  return { points: Math.min(24, Math.round(amount * weight)), reason };
}

function compareAdditional(
  input: Input,
  s: Situation,
  rows: Ranked[],
  catalog: Entry[],
) {
  const rewards = rows.filter((r) => random(r.entry));
  if (!rewards.length) return;
  const held = s.held,
    one = held.length === 1;
  const skills = catalog
    .filter((e) => e.hero === input.hero && e.kind === "ability")
    .map((e) => e.name);
  const known = (input.augments ?? [])
    .filter((t) => readRoll(t).upside > 0)
    .map(norm);
  const invested = one && known.some((v) => v.includes(norm(held[0].name)));
  const alsoFull =
    s.active.length > 0 &&
    s.active.every((e) =>
      input.context?.fullSockets?.includes(
        [e.collection, e.kind, e.key].join("/"),
      ),
    );
  for (const r of rewards) {
    const tier =
      r.entry.key === "random_legendary"
        ? 92
        : r.entry.key === "random_rare"
          ? 81
          : 75;
    r.score = tier + (invested ? 3 : 0) - (one ? 0 : 15) - (alsoFull ? 16 : 0);
    r.reasons = [
      one
        ? "Only " + held[0].name + " can be targeted in your recorded build."
        : "Any of your " + held.length + " souvenirs could receive this roll.",
    ];
    if (alsoFull)
      r.reasons.unshift(
        "No confirmed space. Check whether you can free a socket.",
      );
  }
  for (const r of rows) {
    const e = r.entry;
    if (e.kind !== "souvenir" || r.score < 25) continue;
    if (e.pool?.length && !e.pool.includes(input.hero)) {
      r.score = 0;
      r.reasons = ["Outside this hero’s souvenir pool. Check the card."];
      continue;
    }
    const links = held.map((a) => linkage(a, e, skills)).filter((x) => !!x);
    const link = links.find((x) => x.strong) ?? links[0];
    const names = new Set([...held, e].map((x) => x.name));
    const tags = traitsOf(e);
    const urgent = (s.tank || s.task === "tank") && s.known && !input.lives;
    const defensive = tags.some((t) =>
      ["health", "armor", "barrier", "heal"].includes(t),
    );
    let text = "";
    if (
      names.has("Gatling Core") &&
      (e.name === "Gatling Core" ? held : [e]).some((x) =>
        [
          "Conifer Caltrops",
          "Trample Claws",
          "Explosive Boots",
          "Unicycle",
        ].includes(x.name),
      )
    ) {
      r.score = Math.min(r.score, 45);
      text =
        "Gatling Core loses its stacks when you move. This pairing rewards movement.";
    } else if (urgent && e.name === "Phoenix Ash") {
      r.score = 98;
      text =
        "A revive protects your frontline at zero lives if the sun survives.";
    } else if (link?.strong) {
      r.score = Math.max(96, Math.min(99, r.score));
      text = link.text;
    } else if (link?.skill) {
      const built = known.some((v) => v.includes(norm(link.skill!)));
      r.score = built ? 96 : 87;
      text =
        link.text +
        (built
          ? " You’ve already upgraded it."
          : " Check whether your existing upgrades help both effects.");
    } else if (urgent && defensive) {
      r.score = Math.min(94, r.score + 10);
      text =
        "At zero lives, weigh this protection against another random roll.";
    } else {
      const shares = held.some((x) =>
        traitsOf(x).some(
          (t) => !["utility", "movement"].includes(t) && tags.includes(t),
        ),
      );
      // Overlap by itself is weak evidence. A second souvenir broadens future roll targets.
      r.score = Math.min(
        shares ? 79 : 71,
        Math.max(1, r.score - (shares ? 3 : 8)),
      );
      text = shares
        ? "Similar benefits, but no confirmed interaction."
        : "No direct link to your current souvenirs is known.";
      if (one)
        text += " Future souvenir rolls could miss " + held[0].name + ".";
    }
    r.reasons = [text, ...r.reasons.filter((t) => !t.includes(text))];
  }
}
