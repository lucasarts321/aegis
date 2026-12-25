import {
  liftPoints,
  popularity,
  type Cohort,
  type Intel,
  type OfferIntel,
  type RollStat,
} from "./intelligence.ts";
import type { Input, Ranked, Situation } from "./shop";
import { eid } from "./context.ts";
import { isInventoryOnly } from "./strategy.ts";

// Names in an effect are data, not a search query. Require one exact source
// and the complete set of stat labels. E.g. "Damage" never implies "Max damage".
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const split = (s: string) => s.split(/\s*[·•]\s*/);
// In "Damage/heal per second" the slash is part of one stat.
const fieldsOf = (s: string) =>
  s.replace(/([a-z])\/(?=[a-z])/gi, "$1 ").split(/[\/,;|]/);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

type Signature = { subject: string; stats: string[]; roll: RollStat };
function signature(roll: RollStat): Signature | undefined {
  const [title, fields, extra] = split(roll.label);
  if (extra !== undefined || !title) return;
  const subject = norm(title);
  if (!subject) return;
  let stats = fields ? fieldsOf(fields).map(norm) : undefined;
  // Combined display labels in the archive and their separate HUD lines.
  if (roll.key === "hoodwink_acorn_shot_base_damage_pct")
    stats = ["bonusdamage", "basedamage"];
  if (roll.key === "item_stat_bonus") stats = ["statandpassivebonuses"];
  if (roll.key === "support_all") stats = ["augmentpower"];
  if (!stats?.length || stats.some((x) => !x)) return;
  return { subject, stats, roll };
}

const penalties = new Set([
  "health",
  "maxhealth",
  "mana",
  "maxmana",
  "agility",
  "intelligence",
  "intellect",
  "strength",
  "allstats",
  "attackspeed",
  "movespeed",
  "movementspeed",
  "damage",
  "attackdamage",
  "spellamp",
  "spellamplification",
]);

function signed(text: string) {
  const value = text.replace(/[−–]/g, "-").trim();
  if (/[+-]\s*[+-]/.test(value)) return;
  const after =
    /^([a-z][a-z0-9 ()'-]*?)\s*:?\s*([+-])\s*(\d+(?:\.\d+)?)%?$/i.exec(value);
  const before = /^([+-])\s*(\d+(?:\.\d+)?)%?\s+([a-z][a-z0-9 ()'-]*)$/i.exec(
    value,
  );
  if (!after && !before) return;
  const [label, sign, n] = after
    ? after.slice(1)
    : [before![3], before![1], before![2]];
  if (!(Number(n) > 0 && Number(n) <= 9999)) return;
  const stat = norm(label);
  const reduction =
    /^(cooldown|manacost|healthcost|castpoint|chargerestoretime|damagetaken|healthlossthreshold|speedpenaltywhenactive|.*slow)$/.test(
      stat,
    );
  const drawback =
    (sign === "-" && penalties.has(stat)) ||
    (sign === "+" && /^(itemgoldcost|itemcost)$/.test(stat));
  // Enemy slow magnitude is displayed with either sign depending on the
  // spell. Self-slow and a reduction of the user's own movement speed differ.
  const enemySlow = stat.endsWith("slow") && !stat.includes("self");
  return {
    stat,
    drawback,
    good: !drawback && (enemySlow || (sign === "-") === reduction),
  };
}

function matches(sig: Signature, source: string, text: string) {
  if (sig.subject !== norm(source.replace(/\s+augment$/i, ""))) return;
  const parts = fieldsOf(text).map(signed);
  if (!parts.length || parts.some((p) => !p)) return;
  const penalty =
    parts.length === sig.stats.length + 1 && parts.at(-1)?.drawback;
  if (penalty) parts.pop();
  if (parts.length !== sig.stats.length || parts.some((p) => !p?.good)) return;
  const expected = new Set(sig.stats);
  for (const p of parts) {
    let field = p!.stat;
    if (sig.roll.key === "item_stat_bonus" && field === "itemstatbonus")
      field = "statandpassivebonuses";
    if (sig.roll.key === "support_all" && field === "affixbonus")
      field = "augmentpower";
    if (!expected.delete(field)) return;
  }
  return { roll: sig.roll, penalty: !!penalty };
}

// Duplicate or conflicting names are not evidence. The candidate set must
// include even rare identities here so that popularity cannot break a tie.
function identify(signatures: Signature[], text: string, source?: string) {
  const groups = split(text);
  if (groups.length > 2) return;
  const name = groups.length === 2 ? groups[0] : source;
  if (!name || (source && norm(source) !== norm(name))) return;
  const found = signatures
    .map((s) => matches(s, name, groups.at(-1)!))
    .filter(Boolean);
  return found.length === 1 ? found[0] : undefined;
}

function matchOffer(
  input: Input,
  s: Situation,
  r: Ranked,
  signatures: Signature[],
) {
  const e = r.entry;
  if (
    !r.effect ||
    r.score <= 0 ||
    e.key === "black_king_bar" ||
    e.key === "dark_carnival_life_pickup" ||
    isInventoryOnly(e)
  )
    return;
  if (e.kind === "ability") {
    if (e.hero !== input.hero) return;
    return identify(
      signatures.filter((x) => x.roll.kind === "ability"),
      r.effect,
      e.name,
    );
  }
  if (e.kind === "item") return identify(signatures, r.effect);
  if (e.kind !== "upgrade") return;
  if (e.key === "support_all")
    return identify(
      signatures.filter((x) => x.roll.key === "support_all"),
      r.effect,
      e.name,
    );
  if (e.key === "item_stats")
    return identify(
      signatures.filter((x) => x.roll.key === "item_stat_bonus"),
      r.effect,
      e.name,
    );
  const held = s.held.find((item) => e.key === "relic_" + item.key);
  if (held)
    return identify(
      signatures.filter((x) => x.roll.kind === "souvenir"),
      r.effect,
      held.name,
    );
}

// Rank by *distinct winning builds*, never raw sockets. Stacking is a
// bounded secondary signal. Preserve late-loss counts for comparison only.
function eligible(group: Cohort, s: Situation) {
  const unique = new Set<string>();
  return group.rolls
    .filter((r) => {
      if (
        !r.key ||
        !r.label ||
        unique.has(r.key) ||
        !count(r.wins) ||
        !r.wins ||
        r.wins > group.wins ||
        !count(r.stacked) ||
        r.stacked > r.wins ||
        !count(r.copies) ||
        r.copies < r.wins + r.stacked ||
        /^(?:eldritch_|event_npc_)/.test(r.key) ||
        /\blegacy\b/i.test(r.label)
      )
        return false;
      if (
        r.kind === "souvenir" &&
        !s.held.some((x) => norm(x.name) === norm(split(r.label)[0]))
      )
        return false;
      unique.add(r.key);
      return true;
    })
    .sort(
      (a, b) =>
        b.wins - a.wins ||
        b.stacked - a.stacked ||
        a.label.localeCompare(b.label),
    );
}

const popular = (r: RollStat, n: number) => n >= 10 && r.wins >= 3;

/** Does this roll belong to the opening souvenir or a skill it names? */
export function supports(
  roll: RollStat,
  opener: { name: string; description?: string },
) {
  const subject = norm(split(roll.label)[0]);
  return (
    subject === norm(opener.name) ||
    (roll.kind === "ability" &&
      subject.length > 3 &&
      norm(opener.description ?? "").includes(subject))
  );
}
/** Augments worth hunting for this opening souvenir. Its own rolls lead,
 * then the ones that most separate wins from round 15 losses. */
export function chase(
  intel: Cohort,
  opener: { name: string; description?: string },
) {
  if (intel.wins < 10) return [];
  const list = intel.rolls.filter(
    (r) => r.kind !== "utility" && popular(r, intel.wins),
  );
  if (!list.some((r) => r.lift !== undefined)) return list;
  // Skip rare rolls. A shop is unlikely to show one.
  const found = list.filter(
    (r) => r.lift !== undefined && r.wins * 10 >= intel.wins,
  );
  const own = found.filter((r) => supports(r, opener));
  const rest = found.filter((r) => !own.includes(r) && r.lift! >= 0.025);
  const best = (a: RollStat, b: RollStat) => b.lift! - a.lift!;
  return [...own.sort(best), ...rest.sort(best)];
}
const percent = (hits: number, total: number) =>
  total ? Math.round((100 * hits) / total) : 0;
function learnedReason(roll: RollStat, group: Cohort, points: number) {
  const won = percent(roll.wins, group.wins),
    lost = percent(roll.late, group.late);
  const shares =
    won + "% of wins and " + lost + "% of round 15 losses with " + group.opener;
  if (points > 0 ? won > lost : points < 0 ? won < lost : false)
    return roll.label + " finished in " + shares + ".";
  return points > 0
    ? roll.label + " leans toward wins among builds with similar gear."
    : points < 0
      ? roll.label + " leans toward losses among builds with similar gear."
      : roll.label + " finished in " + shares + ". No clear difference.";
}
export function analyze(
  input: Input,
  s: Situation,
  ranked: Ranked[],
): Intel | undefined {
  const book = input.book;
  if (
    !book ||
    !s.opener ||
    input.context?.community === false ||
    (input.context?.difficulty ?? 5) !== 5
  )
    return;
  const group = book.cohorts.find(
    (c) => c.hero === input.hero && c.opener === s.opener!.name,
  );
  if (!group || !count(group.wins) || !group.wins) return;
  const rolls = eligible(group, s);
  const intel: Intel = {
    ...group,
    rolls,
    archive: book.meta.id,
    offers: [],
    chase: chase({ ...group, rolls }, s.opener),
  };
  if (
    input.round !== "shop" ||
    input.goldKnown === false ||
    ranked.some((r) => r.cost === null)
  )
    return intel;
  const signals = rolls.map(signature).filter((x): x is Signature => !!x);
  const seen = new Map<string, number>();
  for (const active of input.augments ?? []) {
    const key = identify(signals, active)?.roll.key;
    if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const available = s.active.filter(
    (e) => !isInventoryOnly(e) && !input.context?.fullSockets?.includes(eid(e)),
  );
  const protectedFight =
    s.near || s.tank || s.task === "tank" || (s.known && input.lives === 0);
  for (const r of ranked) {
    const identified = matchOffer(input, s, r, signals);
    if (!identified) continue;
    const { roll, penalty } = identified;
    const observed = seen.get(roll.key) ?? 0;
    const common = popular(roll, group.wins);
    const limited =
      r.entry.kind === "item"
        ? s.active.length >= 6
        : s.active.length > 0 && !available.length;
    // Never assume a host has space or change a socket instruction. Only
    // mention an applicable host already active or printed on this offer.
    const host = roll.hosts.find(
      ([name, hits]) =>
        count(hits) &&
        hits >= 3 &&
        hits <= roll.wins &&
        hits * 4 >= roll.wins &&
        (r.entry.kind === "item"
          ? r.entry.name === name
          : available.some((e) => e.name === name)),
    );
    // Learned values exist only after beating popularity on unseen matches.
    const learned = !!book.meta.learned && roll.lift !== undefined;
    const lift = learned
      ? liftPoints(observed ? (roll.again ?? 0) : roll.lift!)
      : 0;
    const reasons = [
      learned && common && !observed
        ? learnedReason(roll, group, lift)
        : roll.label +
          " appeared in " +
          roll.wins +
          "/" +
          group.wins +
          " winning builds.",
    ];
    if (observed)
      reasons.push(
        observed + " logged. " + roll.stacked + " winning builds stacked it.",
      );
    if (penalty) reasons.push("Check the penalty on this roll.");
    if (host)
      reasons.push(
        host[1] + " used it on " + host[0] + ". Check socket space.",
      );
    if (!common) reasons.push("Small sample. Reference only.");
    let bonus = 0;
    if (common && !protectedFight && !limited && r.score >= 42) {
      // Shrink towards no intervention in sparse cohorts. Once the user
      // has this roll, evidence of stacking matters more than first use.
      const hits = observed ? roll.stacked : roll.wins;
      const points = learned
        ? lift
        : book.meta.learned
          ? 0
          : popularity(hits, roll.stacked, group.wins);
      // A weak record can break a tie. It never talks the player out of the
      // opening souvenir's build or drops an offer below the buying line.
      if (points < 0 && !supports(roll, s.opener))
        bonus = Math.max(points, 42 - r.score);
      if (points > 0)
        bonus = Math.max(
          0,
          Math.min(
            8,
            96 - r.score,
            Math.round(
              (points + (host && !learned ? 1 : 0)) * (penalty ? 0.5 : 1),
            ),
          ),
        );
    }
    const evidence: OfferIntel = {
      name: r.entry.name,
      key: roll.key,
      label: roll.label,
      bonus,
      // Kept even where a fight or full sockets rule out a score change.
      ...(learned && common ? { lift } : {}),
      reason: reasons.join(" "),
      ...(observed ? { observed } : {}),
    };
    r.intel = evidence;
    intel.offers.push(evidence);
    if (bonus) {
      r.score += bonus;
      r.reasons.splice(1, 0, evidence.reason);
    }
  }
  return intel;
}

const known = new WeakMap<object, Map<string, Signature[]>>();
/** Which recorded augment a card shows. Unlike the advice above it needs no
 * record with this first souvenir, and a number that was not read is fine. */
export function rollKey(
  book: Input["book"],
  hero: string,
  effect: string,
  name?: string,
): string | undefined {
  if (!book) return;
  const heroes = known.get(book) ?? new Map<string, Signature[]>();
  known.set(book, heroes);
  if (!heroes.has(hero))
    heroes.set(hero, [
      ...new Map(
        book.cohorts
          .filter((c) => c.hero === hero)
          .flatMap((c) => c.rolls)
          .filter((r) => r.kind === "ability")
          .flatMap((r) => {
            const s = signature(r);
            return s ? [[r.key, s] as const] : [];
          }),
      ).values(),
    ]);
  const groups = split(effect);
  const subject = norm(groups.length > 1 ? groups[0] : (name ?? ""));
  const stats = fieldsOf(groups.at(-1)!)
    .map((x) => norm(x.replace(/[+\-−–]?\s*\d+(?:\.\d+)?\s*%?/g, "")))
    .filter(Boolean)
    .map((x) => (/^levels?$/.test(x) ? "additionallevels" : x));
  const found = heroes
    .get(hero)!
    .filter(
      (s) =>
        s.subject === subject &&
        s.stats.every((x) => stats.includes(x)) &&
        // One more field can only be a penalty.
        stats
          .filter((x) => !s.stats.includes(x))
          .every((x) => penalties.has(x)),
    )
    .sort((a, b) => b.stats.length - a.stats.length);
  if (found.length)
    return found[0].stats.length === found[1]?.stats.length
      ? undefined
      : found[0].roll.key;
  // The card can shorten a label, "Cast range" for "Ability cast range". Only
  // one augment of the ability may fit.
  const near = heroes.get(hero)!.filter(
    (s) =>
      s.subject === subject &&
      stats.length > 0 &&
      s.stats.some((y) => {
        const long = y.replace(/dmg/g, "damage");
        return long.includes(stats[0]) || stats[0].includes(long);
      }),
  );
  return near.length === 1 ? near[0].roll.key : undefined;
}
