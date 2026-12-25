import type { Entry } from "./reference";
import type { Scan } from "./vision";
import type { RunContext } from "./context";
import type { SocketCheck } from "./reward-tools";
import { socketIcons, focusedHero, type SocketIcon } from "./socket-icons.ts";
import {
  pendingSocket,
  socketText,
  socketPanel,
  type SocketPanel,
  type SocketText,
} from "./socket-text.ts";
import { AugmentMemory, type ItemMemory } from "./augment-memory.ts";
import { componentRolls, type Bundle } from "./component-rolls.ts";
import { isInventoryOnly } from "./strategy.ts";

// These are the only socket facts leaving the frame reader. No pixels, OCR
// transcript, player names, speculative item effects or predictions are saved.
export type SocketFrame = {
  icons: SocketIcon[];
  bundles?: Bundle[];
  obscured?: SocketPanel;
  cards: SocketText[];
  pending?: SocketText;
  focus?: "same" | "other";
};
export function readSockets(
  scan: Scan,
  entries: Entry[],
  hero: string,
): SocketFrame {
  const icons = socketIcons(scan);
  const name = focusedHero(scan, entries);
  const bundles =
    name && name !== hero ? [] : componentRolls(scan, entries, hero);
  const obscured =
    !icons.length && name === hero
      ? socketPanel(scan, entries, hero)
      : undefined;
  return {
    icons,
    ...(bundles.length ? { bundles } : {}),
    ...(obscured?.complete ? { obscured } : {}),
    focus: name ? (name === hero ? "same" : "other") : undefined,
    cards: icons.length ? socketText(scan, entries, hero) : [],
    pending: icons.length ? pendingSocket(scan, entries, hero) : undefined,
  };
}

type Binding = {
  index: number;
  curse: SocketText["curse"];
  effect: string;
  source: string;
};
export type SocketItem = SocketIcon & {
  name: string;
  seen: number;
  source: string;
  effects: string[];
  curse: SocketText["curse"];
  bindings: Binding[];
  memory?: ItemMemory;
};
const grade: Record<string, string> = {
  Common: "green",
  Uncommon: "blue",
  Rare: "purple",
  Legendary: "yellow",
  Eldritch: "red",
};
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const key = (a: SocketIcon) => JSON.stringify([a.host, a.colors, a.redRims]);
const normals = (t: string) => t.toLowerCase().replace(/[^a-z0-9+%-]/g, "");
const matches = (t: SocketText, item: SocketIcon, n: number) =>
  t.complete &&
  !!t.effect &&
  grade[t.tier] === item.colors[n] &&
  (t.curse === "attached"
    ? item.redRims.includes(n)
    : t.curse === "full"
      ? item.colors[n] === "red"
      : !item.redRims.includes(n));
const identity = (i: SocketItem) =>
  JSON.stringify([key(i), i.bindings, i.memory]);
export const socketIdentity = (items: SocketItem[]) =>
  items.map((i) => [i.slot, identity(i)]).join("|");
type Placement = {
  roll: SocketText;
  when: number;
  before: SocketIcon[];
  layout: string;
};
type Index = Map<string, Entry>;
type Positions = Record<string, string>;
type Sight = { item: SocketIcon; at: number };

// Session-local consensus. A tooltip supplies text only when the matching
// item, socket index, tier and curse state agree with the independent HUD.
export class SocketWatch {
  private memory = new AugmentMemory();
  private hidden?: {
    at: number;
    slot: number;
    id: string;
    panel: SocketPanel;
    repeat: boolean;
  };
  private previous = new Map<number, Sight>();
  private stable = new Map<number, SocketItem>();
  private candidate?: Placement;
  private roll?: { stamp: string; at: number };
  private last = -Infinity;
  // Expose only a repeated loose card while it is still visible, before
  // any socket changes. The placement tracker can outlive this preview.
  get incoming(): SocketText | undefined {
    return this.candidate?.when === this.last ? this.candidate.roll : undefined;
  }
  reset() {
    this.memory.reset();
    this.hidden = undefined;
    this.previous.clear();
    this.stable.clear();
    this.last = -Infinity;
    this.candidate = undefined;
    this.roll = undefined;
  }
  step(
    frame: SocketFrame,
    positions: Positions | undefined,
    library: Index,
    at: number,
  ): SocketItem[] {
    if (!positions || !Number.isFinite(at)) {
      this.reset();
      return [];
    }
    if (at <= this.last || at - this.last > 4) this.reset();
    this.last = at;
    const ids = Array.from({ length: 6 }, (_, i) => positions[i] ?? "");
    const layout = JSON.stringify(ids);
    const allGear = Array.from({ length: 9 }, (_, i) => positions[i] ?? "");
    const unique = (id: string) =>
      allGear.indexOf(id) === allGear.lastIndexOf(id);
    const active = ids.filter((id) => {
      const e = library.get(id);
      return e?.kind === "item" && !isInventoryOnly(e);
    });
    let icons = frame.icons
      .filter((i) => {
        const e = library.get(i.host);
        return (
          i.slot >= 0 &&
          i.slot < 6 &&
          ids[i.slot] === i.host &&
          unique(i.host) &&
          active.filter((id) => id === i.host).length === 1 &&
          frame.icons.filter((j) => j.slot === i.slot).length === 1 &&
          e?.kind === "item" &&
          !isInventoryOnly(e) &&
          i.occupied + i.empty === i.colors.length &&
          i.colors.length > 0 &&
          i.empty === i.colors.filter((c) => c === "empty").length
        );
      })
      .sort((a, b) => a.slot - b.slot);
    // Spectating a teammate changes the HUD without changing player GSI.
    // A single shared set of boots is never enough to identify the owner.
    if (
      frame.focus === "other" ||
      frame.icons.some((i) => i.host && ids[i.slot] !== i.host) ||
      (icons.length < 2 && frame.focus !== "same")
    )
      icons = [];
    const allVisible = icons.length === active.length && active.length > 0;
    // A loose card is never an equipped roll. Record the before-image only if
    // two identical signed card reads agree and every active item is accounted for.
    const p = frame.pending;
    if (
      this.candidate &&
      (this.candidate.layout !== layout || at - this.candidate.when > 3.25)
    )
      this.candidate = undefined;
    if (p?.complete && p.effect && grade[p.tier] && allVisible) {
      const stamp = JSON.stringify([normals(p.effect), p.tier, p.curse]);
      const prior = this.roll;
      const agree = prior && prior.stamp === stamp && at - prior.at <= 1.1;
      if (
        this.candidate &&
        stamp !==
          JSON.stringify([
            normals(this.candidate.roll.effect),
            this.candidate.roll.tier,
            this.candidate.roll.curse,
          ])
      )
        this.candidate = undefined;
      if (
        agree &&
        icons.every((i) => {
          const b = this.previous.get(i.slot);
          return b && key(b.item) === key(i);
        })
      ) {
        this.candidate = { roll: p, when: at, before: icons, layout };
      }
      this.roll = { stamp, at };
    } else this.roll = undefined;

    // Avoid inferring an equip across an occlusion, simultaneous second change,
    // reroll, recipe, swap, backpack transfer or a different color.
    let placement: { slot: number; entry: Binding } | undefined;
    if (this.candidate && allVisible) {
      const { before, roll } = this.candidate;
      const changed = icons.filter(
        (i, j) => i.slot !== before[j]?.slot || key(i) !== key(before[j]),
      );
      if (changed.length === 1) {
        const item = changed[0],
          old = before.find((b) => b.slot === item.slot);
        const index =
          old?.colors.findIndex((c, j) => c !== item.colors[j]) ?? -1;
        if (
          old &&
          old.host === item.host &&
          index >= 0 &&
          old.colors[index] === "empty" &&
          same(
            old.colors,
            item.colors.map((c, j) => (j === index ? "empty" : c)),
          ) &&
          same(
            old.redRims,
            item.redRims.filter((j) => j !== index),
          ) &&
          matches(roll, item, index)
        ) {
          const last = this.previous.get(item.slot);
          if (last && key(last.item) === key(item)) {
            placement = {
              slot: item.slot,
              entry: {
                index,
                effect: roll.effect,
                curse: roll.curse,
                source: "Observed placement",
              },
            };
            this.candidate = undefined;
          }
        } else this.candidate = undefined;
      } else if (changed.length > 1) this.candidate = undefined;
    } else if (!allVisible) this.candidate = undefined;
    for (const [slot, old] of this.stable) {
      const now = icons.find((i) => i.slot === slot);
      // A unit selection or a dark intermission can hide every icon. Retain
      // labels privately while GSI still shows the exact item. They cannot be
      // used until two fresh matching frames re-establish the same socket.
      if (
        ids[slot] !== old.host ||
        !unique(old.host) ||
        at - old.seen > 90 ||
        (now && now.host !== old.host)
      )
        this.stable.delete(slot);
    }
    // The item's own tooltip can obscure the entire socket grid. Keep a
    // repeated, complete read privately until the same owner's grid returns.
    const panel = frame.obscured;
    const held = this.hidden;
    if (
      held &&
      (frame.focus === "other" ||
        held.id !== ids[held.slot] ||
        at - held.at > 4 ||
        !unique(held.id))
    )
      this.hidden = undefined;
    if (
      frame.focus === "same" &&
      panel?.complete &&
      panel.cards.length &&
      icons.length === 0
    ) {
      const slots = ids
        .map((id, i) => (library.get(id)?.name === panel.host ? i : -1))
        .filter((i) => i >= 0);
      const slot = slots[0];
      if (slots.length === 1 && unique(ids[slot])) {
        const repeat =
          this.hidden &&
          at - this.hidden.at <= 1.25 &&
          this.hidden.slot === slot &&
          same(this.hidden.panel, panel);
        this.hidden = { at, slot, id: ids[slot], panel, repeat: !!repeat };
      } else this.hidden = undefined;
    }
    const next = new Map<number, Sight>();
    const rows: SocketItem[] = [];
    for (const i of icons) {
      const prior = this.previous.get(i.slot);
      next.set(i.slot, { item: i, at });
      if (!prior || at - prior.at > 1.4 || key(prior.item) !== key(i)) continue;
      const old = this.stable.get(i.slot);
      const name = library.get(i.host)!.name;
      // Preserve labels only on the same item and unchanged individual sockets.
      const bindings =
        old && old.host === i.host && old.colors.length === i.colors.length
          ? old.bindings.filter(
              (b) =>
                i.colors[b.index] === old.colors[b.index] &&
                i.redRims.includes(b.index) === old.redRims.includes(b.index),
            )
          : [];
      const add = (b: Binding) => {
        const idx = bindings.findIndex((x) => x.index === b.index);
        if (idx < 0) bindings.push(b);
        else bindings[idx] = b;
      };
      if (placement?.slot === i.slot) add(placement.entry);
      const cached = this.hidden;
      let delayed: SocketText[] = [];
      if (cached?.slot === i.slot) {
        this.hidden = undefined;
        if (
          cached.repeat &&
          cached.panel.cards.length === cached.panel.occupied &&
          cached.id === i.host &&
          cached.panel.occupied === i.occupied &&
          cached.panel.empty === i.empty &&
          cached.panel.cards.every(
            (card) =>
              card.host === name &&
              grade[card.tier] === i.colors[card.index] &&
              (!card.complete || matches(card, i, card.index)),
          )
        )
          delayed = cached.panel.cards;
      }
      for (const card of [...delayed, ...frame.cards]) {
        if (!matches(card, i, card.index)) continue;
        if (
          card.host
            ? card.host !== name ||
              ids.filter((id) => library.get(id)?.name === name).length !== 1
            : card.slot !== i.slot
        )
          continue;
        if (card.slot >= 0 && card.slot !== i.slot) continue;
        add({
          index: card.index,
          effect: card.effect,
          curse: card.curse,
          source: card.host ? "Item tooltip" : "Socket panel",
        });
      }
      bindings.sort((a, b) => a.index - b.index);
      const known = bindings.filter((b) => b.curse === "attached");
      const curse = known.length
        ? "attached"
        : bindings.some((b) => b.curse === "full")
          ? "full"
          : i.occupied > 0 &&
              bindings.length === i.occupied &&
              bindings.every((b) => b.curse === "none")
            ? "none"
            : "unknown";
      const row: SocketItem = {
        ...i,
        name,
        seen: at,
        bindings,
        effects: bindings.map((b) => b.effect),
        curse,
        source:
          [...new Set(bindings.map((b) => b.source))].join(" + ") ||
          "HUD + GSI",
      };
      this.stable.set(i.slot, row);
      rows.push(row);
    }
    this.previous = next;
    return this.memory.step(rows, frame, positions, library, at);
  }
}

// Merge typed entries by multiplicity. Seeing two copies on different items
// is additional evidence, while typing an existing roll is not a third copy.
export function socketPlan(
  rows: SocketItem[],
  library: Index,
  context: RunContext,
  openerId: string | undefined,
  manual: string[] = [],
  override?: SocketCheck,
) {
  const full = [
    ...new Set([
      ...(context.fullSockets ?? []),
      ...rows.filter((r) => !r.empty).map((r) => r.host),
    ]),
  ];
  const opener = openerId ? library.get(openerId) : undefined;
  const extras: string[] = [],
    notes: string[] = [];
  const remaining = manual.map(normals);
  const options: { rating: number; check: SocketCheck }[] = [];
  const coreFit = (b: Binding) => {
    const title = b.effect.split("·")[0].trim();
    if (!title || b.curse === "full") return false;
    return (
      title === "Item Base Stats" ||
      (!!opener &&
        (title === opener.name ||
          (title.length >= 5 &&
            normals(opener.description ?? "").includes(normals(title)))))
    );
  };
  for (const item of rows) {
    for (const b of [...item.bindings, ...(item.memory?.unassigned ?? [])]) {
      if (b.curse === "full") continue;
      const label = normals(b.effect.split(" / ").join("/"));
      const existing = remaining.findIndex(
        (x) =>
          x === label ||
          (b.curse === "attached" &&
            x === normals(b.effect.split(" / ").slice(0, -1).join("/"))),
      );
      if (existing >= 0) remaining.splice(existing, 1);
      else extras.push(b.effect);
    }
    const confirmed = item.bindings.filter(coreFit);
    const priority = (b: Binding) =>
      (b.curse === "attached" ? 80 : 0) +
      (item.colors[b.index] === "yellow" ? 14 : 0) +
      (opener && b.effect.startsWith(opener.name + " ·") ? 9 : 0);
    const target = [...confirmed].sort((a, b) => priority(b) - priority(a))[0];
    if (!target) continue;
    const clean = target.curse === "attached";
    const unverified =
      item.bindings.length !== item.occupied || item.curse !== "none";
    const check: SocketCheck = {
      host: item.host,
      core: target.effect,
      useful: confirmed.length,
      total: item.occupied,
      open: item.empty > 0 && !full.includes(item.host),
      curse: clean ? "attached" : unverified ? "unknown" : "none",
      upgradable: false,
      charge: false,
    };
    if (clean || check.open)
      options.push({
        rating: priority(target) + Math.min(confirmed.length, 5),
        check,
      });
  }
  options.sort((a, b) => b.rating - a.rating);
  const socket = override ?? options[0]?.check;
  const equipped = rows.find((r) => r.host === socket?.host);
  if (!override && equipped && socket?.curse === "attached") {
    notes.push(
      equipped.name +
        " · " +
        socket.core +
        ". Check this attached penalty before cleansing.",
    );
  }
  return {
    context: full.length ? { ...context, fullSockets: full } : context,
    augments: [...manual, ...extras],
    socket,
    notes,
  };
}

export function inspectionFor(row: SocketItem): SocketCheck {
  const visible =
    row.bindings.find((b) => b.curse === "attached") ??
    row.bindings.find((b) => b.curse === "full") ??
    row.bindings[0];
  return {
    host: row.host,
    total: row.occupied,
    open: row.empty > 0,
    core: visible?.effect ?? "",
    useful: 0,
    curse: visible?.curse === "attached" ? "attached" : row.curse,
    charge: false,
    upgradable: false,
  };
}
