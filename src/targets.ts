import type { Entry } from "./reference";
import type { Input, Offer, Situation } from "./shop";
import type { SocketItem } from "./sockets";
import { eid } from "./context.ts";
import { isInventoryOnly } from "./strategy.ts";
import catalog from "../scripts/puppet-labels.json" with { type: "json" };
import {
  planPlacement,
  type Placement,
  type PlacementCard,
} from "./placement.ts";

export type Target = {
  action: "amplify" | "duplicate" | "cleanse" | "replace";
  state: "ready" | "check" | "hold";
  host?: string;
  name?: string;
  slot?: number;
  index?: number;
  effect?: string;
  reason: string;
  call: string;
  detail?: string;
  available: boolean;
  pending?: boolean;
  alternative?: string;
  useful?: number;
  offerId?: string;
};

const norm = (v: string) =>
  v.toLowerCase().replace(/[−–]/g, "-").replace(/\s+/g, " ").trim();
const tier = ["green", "blue", "purple", "yellow"];
const tierName = ["Common", "Uncommon", "Rare", "Legendary"];
type Spec = { key: string; grade: number };
const lookup = new Map<string, Spec[]>();
for (const [key, levels] of Object.entries(catalog.levels)) {
  const label = (catalog.labels as Record<string, string>)[key]?.split(
    " · ",
  )[0];
  if (!label) continue;
  levels.forEach((text, grade) => {
    if (!text) return;
    const value = norm(
      label +
        " · " +
        text
          .replace("Item stat bonus", "Stat and passive bonuses")
          .replace("Affix bonus", "Augment power"),
    );
    lookup.set(value, [...(lookup.get(value) ?? []), { key, grade }]);
  });
}
const penalty = (t: string) =>
  /^(?:(?:max )?(?:health|mana)|agility|strength|all stats|intelligence|intellect|(?:move|movement|attack) speed|(?:attack )?damage|spell amp(?:lification)?) -[1-9]\d*(?:\.\d+)?%?$|^(?:shop item cost|item gold cost|item cost) \+[1-9]\d*(?:\.\d+)?%?$/.test(
    norm(t),
  );
const amp = (v: string | undefined) =>
  /^(?:augment amplifier\s*·\s*)?(?:affix bonus|augment power)\s*:?\s*\+\s*(15|25|35)%$/i.exec(
    v?.trim() ?? "",
  )?.[1];
type Row = SocketItem;
type Benefit = {
  score: number;
  stat?: string;
  key: string;
  core: boolean;
  fit: string;
  grade: number;
};
type Roll = Benefit & {
  row: Row;
  index: number;
  effect: string;
  drawback?: string;
  full?: boolean;
};
function location(r: Row, index?: number) {
  return { host: r.host, name: r.name, slot: r.slot, index };
}
const here = (r: Row, index: number) => r.name + " · socket " + (index + 1);
const strongest = (a: Roll, b: Roll) =>
  b.score - a.score || a.row.slot - b.row.slot || a.index - b.index;
const alt = (r: Roll | undefined) =>
  r ? here(r.row, r.index) + " · " + r.effect : undefined;
const open = (r: Row) => r.colors.indexOf("empty");
const source = (e: string) => e.split(" · ")[0];
const leading = (t: string) => t.split(" / ").slice(0, -1).join(" / ");
export function targetAction(key: string) {
  return key === "tool_cleanser"
    ? "cleanse"
    : key === "support_all"
      ? "amplify"
      : key === "tool_duplicator"
        ? "duplicate"
        : undefined;
}

// Every plan starts from current, corroborated equipment. A red pixel alone
// cannot identify a downside. A loose roll is never counted as installed.
export function targetPlan(
  input: Input,
  s: Situation,
  offers: Offer[],
  entries: Entry[],
): {
  targets: Target[];
  place: (picks?: Offer[], consumed?: Set<string>) => Placement | undefined;
} {
  const active = s.active.filter((e) => !isInventoryOnly(e));
  const rows = (input.inventory ?? []).filter(
    (r) =>
      Number.isInteger(r.slot) &&
      r.slot >= 0 &&
      r.slot < 6 &&
      (!input.positions || input.positions[r.slot] === r.host) &&
      active.filter((e) => eid(e) === r.host && e.name === r.name).length ===
        1 &&
      input.inventory!.filter((t) => t.slot === r.slot || t.host === r.host)
        .length === 1 &&
      r.colors.length > 0 &&
      r.colors.length <= 8 &&
      r.colors.every((c) => c === "empty" || c === "red" || tier.includes(c)) &&
      r.redRims.every(
        (j) => Number.isInteger(j) && tier.includes(r.colors[j]),
      ) &&
      new Set(r.redRims).size === r.redRims.length &&
      r.colors.length === r.occupied + r.empty &&
      r.colors.filter((c) => c === "empty").length === r.empty,
  );
  if (!rows.length) return { targets: [], place: () => undefined };
  const free = rows.filter(
    (r) => r.empty > 0 && !input.context?.fullSockets?.includes(r.host),
  );
  const allFull =
    rows.length === active.length && rows.every((r) => r.empty === 0);
  const shop = input.round === "shop" ? offers : [];
  const visible = (k: string) =>
    shop.find((o) => o.entry.key === k && o.entry.kind === "upgrade");
  const tool = visible("support_all");
  const incoming = input.incoming?.complete ? input.incoming : undefined;
  const hasAmp = !!incoming && source(incoming.effect) === "Augment Amplifier";
  const power = amp(hasAmp ? incoming.effect : tool?.effect);
  const group =
    s.opener &&
    input.context?.community !== false &&
    (input.context?.difficulty ?? 5) === 5
      ? input.book?.cohorts.find(
          (x) => x.hero === input.hero && x.opener === s.opener!.name,
        )
      : undefined;
  const allowed = new Set(
    [...entries, ...input.owned, ...shop.map((o) => o.entry)]
      .filter((e) => e.kind === "ability" && e.hero === input.hero)
      .map((e) => e.name),
  );
  const opener = s.opener;
  const combat = s.tank || s.task === "tank" || (s.known && input.lives === 0);
  const fit = (effect: string, color?: string): Benefit | undefined => {
    const title = source(effect);
    // Filter by possession before resolving equal display text and tier.
    const matches = (lookup.get(norm(effect)) ?? []).filter(
      (x) =>
        (!color || tier[x.grade] === color) &&
        (x.key.startsWith("relic_")
          ? s.held.some((e) => e.name === title)
          : x.key === "item_stat_bonus" || allowed.has(title)),
    );
    if (matches.length !== 1) return;
    const { key, grade } = matches[0];
    // Boomstick and Side Gunner each name both an ability and a souvenir.
    const relic = key.startsWith("relic_");
    const direct = relic && opener?.name === title;
    const paired =
      !relic &&
      !!opener &&
      allowed.has(title) &&
      title.length >= 4 &&
      norm(opener.description ?? "").includes(norm(title));
    const defense =
      /resistance|armor|heal|shield|lifesteal|evasion|strength|damage reduction/i.test(
        effect,
      );
    const damage =
      /damage|attack speed|crit|chance|cooldown|attacks|bonus stats/i.test(
        effect,
      );
    const wave = /bounce|radius|targets|area|chain|count|duration/i.test(
      effect,
    );
    const job =
      combat && defense
        ? 13
        : s.task === "wave" && !s.near && wave
          ? 10
          : (s.boss || s.task === "boss" || s.task === "damage") && damage
            ? 10
            : 0;
    const role = job
      ? combat && defense
        ? "survival"
        : wave && !s.near && s.task === "wave"
          ? "wave clear"
          : "damage"
      : "";
    const synergy = direct
      ? 36
      : paired
        ? 26
        : relic
          ? 15
          : title === "Item Base Stats"
            ? 14
            : 0;
    const stat = group?.rolls.find((r) => r.key === key);
    const proven =
      stat &&
      group &&
      group.wins >= 10 &&
      stat.wins >= 3 &&
      stat.wins <= group.wins &&
      stat.stacked <= stat.wins &&
      stat.stacked >= 0;
    const bonus = proven
      ? Math.round((7 * stat.wins + 5 * stat.stacked) / group.wins)
      : 0;
    const reason = direct
      ? "Strengthens your opener, " + title + "."
      : paired
        ? title + " works with " + opener!.name + "."
        : role
          ? "Helps with " + role + "."
          : tierName[grade] + " roll for " + title + ".";
    return {
      key,
      grade,
      core: direct || paired,
      fit: reason,
      score: 20 + grade * 10 + synergy + job + bonus,
      stat: proven
        ? stat.wins.toLocaleString("en-US") +
          " of " +
          group.wins.toLocaleString("en-US") +
          " winning builds used this effect. " +
          stat.stacked.toLocaleString("en-US") +
          " stacked it."
        : undefined,
    };
  };
  const rolls: Roll[] = [];
  for (const row of rows)
    for (const b of row.bindings) {
      const { index, effect } = b;
      const color = row.colors[index];
      if (
        !Number.isInteger(index) ||
        !color ||
        color === "empty" ||
        row.bindings.filter((t) => t.index === index).length !== 1
      )
        continue;
      const rim = row.redRims.includes(index);
      const loss = effect.split(" / ").at(-1)!;
      if (
        b.curse === "full" &&
        color === "red" &&
        effect.startsWith("Eldritch · ") &&
        penalty(effect.slice("Eldritch · ".length))
      ) {
        rolls.push({
          row,
          index,
          effect,
          full: true,
          key: "eldritch",
          grade: -1,
          core: false,
          score: -60,
          fit: "Penalty only.",
        });
        continue;
      }
      if (
        b.curse === "attached"
          ? !rim || !penalty(loss)
          : b.curse !== "none" || rim
      )
        continue;
      const clean = b.curse === "attached" ? leading(effect) : effect;
      const quality = fit(clean, color);
      if (!quality) continue;
      rolls.push({
        ...quality,
        row,
        index,
        effect,
        drawback: b.curse === "attached" ? loss : undefined,
      });
    }
  const actions: Target[] = [];
  const add = (
    action: Target["action"],
    available: boolean,
    item: Omit<Target, "action" | "available">,
  ) => actions.push({ action, available, ...item });
  const urgency = (r: Roll) =>
    r.score +
    (combat && /health|strength|all stats|move/i.test(r.drawback!) ? 22 : 0) +
    (s.near && /damage|agility|attack speed|spell/i.test(r.drawback!) ? 10 : 0);
  const curses = rolls
    .filter((r) => r.drawback)
    .sort((a, b) => urgency(b) - urgency(a) || strongest(a, b));
  const c = curses[0];
  const fully = rolls.filter((r) => r.full);
  const red = rows.find((r) => r.redRims.length);
  add(
    "cleanse",
    !!visible("tool_cleanser"),
    c
      ? {
          ...location(c.row, c.index),
          state: "ready",
          call: "Cleanse " + here(c.row, c.index),
          effect: c.effect,
          reason:
            "Remove " + c.drawback + " and keep " + leading(c.effect) + ".",
          detail: [c.fit, c.stat].filter(Boolean).join(" "),
          alternative: alt(curses[1]),
        }
      : red
        ? {
            ...location(red),
            state: "check",
            call: "Inspect " + red.name,
            reason:
              "A red rim needs a readable attached penalty. Hover the item before cleansing.",
          }
        : {
            state: "hold",
            call: "Hold the Cleanser",
            reason: fully.length
              ? "Cleansing " +
                here(fully[0].row, fully[0].index) +
                " destroys the entire Eldritch roll."
              : "No attached penalty is confirmed. Cleansing a fully Eldritch roll destroys it.",
          },
  );

  const cleanRolls = rolls
    .filter((r) => !r.full && !r.drawback)
    .sort(strongest);
  const canCopy = cleanRolls.filter((r) => r.score >= 48);
  const copy = canCopy.find((r) => free.includes(r.row)) ?? canCopy[0];
  const exact = copy && free.includes(copy.row);
  add(
    "duplicate",
    !!visible("tool_duplicator"),
    copy
      ? {
          ...location(copy.row, copy.index),
          effect: copy.effect,
          state: exact ? "ready" : free.length ? "check" : "hold",
          call: exact
            ? "Duplicate " + here(copy.row, copy.index)
            : free.length
              ? "Check copy destination"
              : "Hold the Duplicator",
          reason: exact
            ? copy.fit + " Select this exact roll with the Duplicator."
            : free.length
              ? here(copy.row, copy.index) +
                " is full. Confirm the copy can go to " +
                here(free[0], open(free[0])) +
                " before using the tool."
              : "No verified free socket for a copy of " +
                here(copy.row, copy.index) +
                ".",
          detail: [copy.stat, "Ditto copies a random roll on the chosen item."]
            .filter(Boolean)
            .join(" "),
          alternative: alt(
            canCopy.find((r) => r !== copy && free.includes(r.row)),
          ),
        }
      : {
          state: "hold",
          call: "Hold the Duplicator",
          reason: c
            ? "Cleanse the attached penalty first. Check the roll again before copying."
            : "Reveal a strong, clean roll and confirm room for a copy.",
        },
  );

  const hosts = free
    .map((row) => {
      // An Amplifier acts on the whole item. A verified roll whose exact
      // index is still ambiguous can contribute here, never to a targeted
      // Cleanser, Duplicator or replacement.
      const group = row.memory?.unassigned ?? [];
      const hostOnly = group.flatMap((b) => {
        const color = row.colors[b.indices[0]];
        if (
          b.curse !== "none" ||
          !color ||
          !b.indices.every(
            (i) =>
              row.colors[i] === color &&
              !row.redRims.includes(i) &&
              !row.bindings.some((k) => k.index === i),
          )
        )
          return [];
        const roll = fit(b.effect, color);
        return roll ? [{ ...roll, effect: b.effect }] : [];
      });
      const useful = [...cleanRolls.filter((r) => r.row === row), ...hostOnly];
      const losses = fully.filter((r) => r.row === row);
      const knownPenalty = losses
        .map((r) => r.effect.slice("Eldritch · ".length))
        .join(", ");
      const dangerous = row.colors.includes("red") || !!row.redRims.length;
      const installed = [...row.bindings, ...group].some(
        (b) => source(b.effect) === "Augment Amplifier",
      );
      const unseen = row.occupied - useful.length;
      return {
        row,
        useful,
        unseen,
        dangerous,
        knownPenalty,
        unresolvedDanger:
          dangerous &&
          (!!row.redRims.length ||
            losses.length !== row.colors.filter((c) => c === "red").length ||
            unseen !== losses.length),
        installed,
        safe: !unseen && !dangerous && !installed && useful.length >= 2,
        // When every candidate requires inspection, discount each signed
        // downside by a common roll. A known penalty always prevents "ready".
        score: useful.reduce((a, r) => a + r.score, 0) - 20 * losses.length,
      };
    })
    .filter((h) => h.row.occupied >= 2)
    .sort(
      (a, b) =>
        Number(b.safe) - Number(a.safe) ||
        Number(a.unresolvedDanger) - Number(b.unresolvedDanger) ||
        Number(a.installed) - Number(b.installed) ||
        b.score - a.score ||
        b.row.occupied - a.row.occupied,
    );
  const h = hosts[0];
  const unresolved =
    !!(tool || hasAmp) &&
    (!power ||
      (hasAmp &&
        (incoming!.curse !== "none" ||
          tierName.indexOf(incoming!.tier) !==
            ["", "15", "25", "35"].indexOf(power))));
  const ampReady = h?.safe && !unresolved;
  const subjects = h?.useful.map((r) => source(r.effect)) ?? [];
  const summary = [...new Set(subjects)]
    .map((label) => {
      const count = subjects.filter((v) => v === label).length;
      return count > 1 ? count + "× " + label : label;
    })
    .join(", ");
  const boost = power
    ? "+" + power + "% to the other augments on this item. "
    : "Only other augments on this item benefit. ";
  add(
    "amplify",
    !!tool,
    h
      ? {
          ...location(h.row, open(h.row)),
          effect: h.useful.map((r) => r.effect).join(" • ") || undefined,
          useful: h.useful.length,
          state: ampReady ? "ready" : "check",
          call: ampReady
            ? "Amplify " + here(h.row, open(h.row))
            : "Inspect " + here(h.row, open(h.row)),
          reason: unresolved
            ? "Verify the signed Amplifier bonus and any attached penalty first."
            : h.dangerous
              ? h.knownPenalty && !h.unresolvedDanger
                ? summary +
                  ". Eldritch · " +
                  h.knownPenalty +
                  ". Check the penalty before amplifying."
                : "Check Eldritch effects before boosting this item. A penalty may be present."
              : h.installed
                ? "Another Amplifier is installed. Verify stacking before spending."
                : h.unseen
                  ? h.useful.length +
                    " of " +
                    h.row.occupied +
                    " effects verified. Hover the item to check the other rolls before amplifying."
                  : boost + h.useful.length + " useful rolls confirmed.",
          detail: ampReady
            ? h.useful[0].fit
            : (!unresolved ? boost : "") +
              "Check socket " +
              (open(h.row) + 1) +
              " before committing.",
          alternative: hosts[1]
            ? hosts[1].row.name +
              " · " +
              hosts[1].useful.length +
              " of " +
              hosts[1].row.occupied +
              " useful rolls confirmed." +
              (hosts[1].dangerous
                ? " Inspect Eldritch effects first."
                : hosts[1].installed
                  ? " Verify Amplifier stacking first."
                  : hosts[1].unseen
                    ? " Inspect unread effects first."
                    : "")
            : undefined,
        }
      : {
          state: "hold",
          call: "Hold the Amplifier",
          reason: free.length
            ? "Wait for two useful augments together on an item with space."
            : "No free socket is confirmed on an active item.",
        },
  );

  // A card attached to a prospective gear purchase cannot be moved freely.
  // Only loose, complete, signed rewards and standalone offers are compared.
  const options = shop
    .flatMap((o) => {
      const e = o.entry;
      const title =
        e.kind === "ability" && e.hero === input.hero
          ? e.name
          : e.kind === "upgrade"
            ? e.key === "item_stats"
              ? "Item Base Stats"
              : s.held.find((x) => e.key === "relic_" + x.key)?.name
            : undefined;
      if (!title || !o.effect) return [];
      const effect = o.effect.includes("·")
        ? o.effect
        : title + " · " + o.effect;
      if (source(effect) !== title) return [];
      const quality = fit(effect);
      if (
        !quality ||
        quality.key.startsWith("relic_") !== e.key.startsWith("relic_")
      )
        return [];
      return [
        {
          ...quality,
          effect,
          offerId: eid(e),
          affordable:
            input.goldKnown !== false &&
            o.cost !== null &&
            o.cost <= input.gold,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.affordable) - Number(a.affordable) || b.score - a.score,
    );
  const signed =
    incoming?.curse === "none" && tierName.includes(incoming.tier)
      ? fit(incoming.effect, tier[tierName.indexOf(incoming.tier)])
      : undefined;
  const weakest = [
    ...fully,
    ...cleanRolls
      .filter(
        (r) =>
          !r.core &&
          r.grade < 2 &&
          !(combat && /heal|shield|armor|resist|strength/i.test(r.effect)),
      )
      .reverse(),
  ][0];
  const upgrade = (next: Benefit) =>
    weakest &&
    next.score >= 48 &&
    next.score - weakest.score >= 30 &&
    (weakest.full || next.core || weakest.key === next.key);
  const best = incoming
    ? signed
      ? { ...signed, effect: incoming.effect, offerId: undefined }
      : undefined
    : ((allFull ? options.find(upgrade) : undefined) ?? options[0]);
  const canReplace = weakest && best && upgrade(best);
  const offered = !!best?.offerId;
  const intact =
    "Replacing destroys the old roll. Use an Extractor first to keep it.";
  if (incoming && !best) {
    add("replace", false, {
      state: hasAmp ? "hold" : "check",
      call: hasAmp ? "Keep existing rolls" : "Inspect the new roll",
      effect: incoming.effect,
      reason: hasAmp
        ? "Use the Amplify plan to find an open socket."
        : incoming.curse === "attached"
          ? "Check the attached penalty before placing this roll. Keep your current augments until the trade is clear."
          : "The new roll could not be confirmed as an improvement. Keep your current augments.",
      detail: intact,
    });
  } else if (free.length) {
    const row =
      free.find((r) => !r.redRims.length && !r.colors.includes("red")) ??
      free[0];
    add("replace", offered, {
      ...location(row, open(row)),
      state: "hold",
      call: "Keep existing rolls",
      reason:
        "Try " +
        here(row, open(row)) +
        " before destroying a roll. Confirm it accepts the new augment.",
      effect: best?.effect,
      detail: intact,
    });
  } else if (!allFull) {
    add("replace", offered, {
      state: "check",
      call: "Check the other items",
      reason: "Confirm every active item is full before sacrificing a roll.",
      detail: intact,
    });
  } else if (canReplace) {
    add("replace", offered, {
      ...location(weakest.row, weakest.index),
      state: "ready",
      call: "Replace " + here(weakest.row, weakest.index),
      effect: weakest.effect + " → " + best.effect,
      offerId: best.offerId,
      reason: intact,
      detail:
        (weakest.full ? "This socket holds only a penalty. " : best.fit + " ") +
        "Confirm the fit. Hover the item after replacing to verify the new roll.",
    });
  } else if (weakest) {
    add("replace", offered, {
      ...location(weakest.row, weakest.index),
      state: "check",
      call: "Review " + here(weakest.row, weakest.index),
      effect: weakest.effect,
      reason: weakest.full
        ? "Penalty only. Confirm a stronger incoming roll first."
        : "Lowest priority among identified rolls. Wait for a clear upgrade.",
      detail: intact,
    });
  } else {
    add("replace", offered, {
      state: "hold",
      call: "Keep existing rolls",
      reason:
        "No confirmed improvement over a replaceable roll. Inspect unread effects first.",
      detail: intact,
    });
  }
  if (incoming) {
    const target = actions.find(
      (t) => t.action === (hasAmp ? "amplify" : "replace"),
    );
    if (target) target.pending = true;
  }
  // Recompute destinations for the card in hand, or for a loose augment in
  // the chosen basket. Never treat the roll on an item purchase as loose.
  function place(
    picks: Offer[] = [],
    consumed = new Set<string>(),
  ): Placement | undefined {
    const held = new Set(picks.map((o) => eid(o.entry)));
    const ampCard = hasAmp || (!incoming && tool && held.has(eid(tool.entry)));
    const selected = options.find((o) => held.has(o.offerId));
    const activeRows = free.filter(
      (r) => !active.some((e) => eid(e) === r.host && consumed.has(e.key)),
    );
    const frame = {
      s,
      hero: input.hero,
      group,
      rolls,
      rows: activeRows,
      complete: active.length === rows.length && !consumed.size,
    };
    let card: PlacementCard | undefined;
    if (ampCard) {
      const target = actions.find((t) => t.action === "amplify");
      const effect = hasAmp
        ? incoming!.effect
        : "Augment Amplifier · Augment power +" + power + "%";
      return planPlacement(
        frame,
        {
          key: "support_all",
          score: 0,
          core: false,
          source: hasAmp ? "revealed" : "shop",
          effect,
        },
        target,
      );
    }
    if (input.incoming && !incoming) return;
    if (incoming) {
      const loss = incoming.effect.split(" / ").at(-1)!;
      const cursed =
        incoming.curse === "attached" &&
        penalty(loss) &&
        tierName.includes(incoming.tier)
          ? fit(leading(incoming.effect), tier[tierName.indexOf(incoming.tier)])
          : undefined;
      const quality = signed ?? cursed;
      if (!quality || !activeRows.length) return;
      card = {
        ...quality,
        source: "revealed",
        effect: incoming.effect,
        drawback: cursed ? loss : undefined,
      };
    } else if (selected) {
      if (picks.some((o) => o.entry.key === "tool_duplicator")) return;
      card = { ...selected, source: "shop" };
    } else if (
      picks.some(
        (o) =>
          o.entry.key === "tool_duplicator" || o.entry.key === "tool_cleanser",
      )
    )
      return;
    const result = planPlacement(frame, card);
    const substitute = actions.find((t) => t.action === "replace");
    const choice = result?.choices[0];
    if (
      result &&
      choice &&
      substitute &&
      substitute.state !== "ready" &&
      !card?.drawback
    ) {
      Object.assign(substitute, {
        ...location(
          activeRows.find((r) => r.host === choice.host)!,
          choice.index,
        ),
        effect: card?.effect,
        reason: result.call + ". " + result.reason,
      });
    }
    return result;
  }
  return { targets: actions, place };
}
