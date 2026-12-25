import type { Entry } from "./reference";
import type { SocketFrame, SocketItem } from "./sockets";
import type { Bundle } from "./component-rolls";
import type { SocketText } from "./socket-text";
import { fullRecipes } from "./recipes.ts";
import { isInventoryOnly } from "./strategy.ts";

export type MemoryEvent = {
  at: number;
  kind:
    | "acquired"
    | "upgraded"
    | "placed"
    | "cleansed"
    | "verified"
    | "moved"
    | "changed";
  text: string;
};
export type MemoryFact = {
  effect: string;
  source: string;
  indices: number[];
  curse: SocketText["curse"];
};
export type ItemMemory = {
  lineage: string[];
  events: MemoryEvent[];
  unassigned: MemoryFact[];
};
type Binding = SocketItem["bindings"][number];
type Seed = Omit<MemoryFact, "indices"> & { color: string };
type History = { lineage: string[]; events: MemoryEvent[] };
type Purchase = History & { at: number; seeds: Seed[] };
type Quote = { at: number; count: number; stamp: string; bundle: Bundle };
type Index = Map<string, Entry>;
type Positions = Record<string, string>;
const grade: Record<string, string> = {
  Common: "green",
  Uncommon: "blue",
  Rare: "purple",
  Legendary: "yellow",
  Eldritch: "red",
};
const keyOf = (h: string) => h.split("/").at(-1)!;
const colorAt = (row: SocketItem, i: number) =>
  row.colors[i] + (row.redRims.includes(i) ? "/rim" : "");
const pattern = (seed: Seed) =>
  seed.color + (seed.curse === "attached" ? "/rim" : "");
const nameOf = (h: string, lib: Index) =>
  lib.get(h)?.name ?? keyOf(h).replaceAll("_", " ");
const distinct = <T>(rows: T[]) => [...new Set(rows)];
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const event = (
  h: History,
  at: number,
  kind: MemoryEvent["kind"],
  text: string,
) => {
  const last = h.events.at(-1);
  if (last?.kind === kind && last.text === text) return;
  h.events = [...h.events.slice(-23), { at, kind, text }];
};
function slots(positions: Positions, lib: Index) {
  const ids = Array.from({ length: 9 }, (_, i) => positions[i]).filter((id) => {
    const e = lib.get(id);
    return e?.kind === "item" && !isInventoryOnly(e);
  });
  return ids;
}
function recipeMatches(b: Bundle) {
  const parts = b.parts.map((p) => keyOf(p.host)).sort();
  return (
    !!parts.length &&
    fullRecipes[keyOf(b.host)]?.some((keys) => same([...keys].sort(), parts))
  );
}

// A displayed card is a possible acquisition, never an equipped effect.
// The snapshot must precede a new inventory ID. Its tier and curse signature
// must still fit the two-frame grid after the purchase.
export class AugmentMemory {
  private lastIds?: string[];
  private quotes = new Map<string, Quote>();
  private tracked = new Map<string, SocketItem>();
  private waiting = new Map<string, Purchase>();
  reset() {
    this.lastIds = undefined;
    this.quotes.clear();
    this.tracked.clear();
    this.waiting.clear();
  }
  private purchase(
    id: string,
    removed: string[],
    added: string[],
    library: Index,
    at: number,
  ): Purchase {
    const purchase: Purchase = { at, seeds: [], events: [], lineage: [] };
    const key = keyOf(id);
    const quote = this.quotes.get(key);
    const bundle =
      quote &&
      quote.count >= 2 &&
      at - quote.at <= 12 &&
      quote.bundle.parts.every(
        (p) =>
          !p.owned ||
          removed.filter((id) => keyOf(id) === keyOf(p.host)).length === 1,
      )
        ? quote.bundle
        : undefined;
    const recipes = fullRecipes[key] ?? [];
    const name = nameOf(id, library);
    const via: string[] = [];
    // Require an unambiguous direct recipe. If two products can consume
    // the same part in one update, neither inherits its socket identities.
    for (const child of removed) {
      const k = keyOf(child);
      if (!recipes.length || !recipes.every((list) => list.includes(k)))
        continue;
      if (
        added.some(
          (other) =>
            other !== id &&
            fullRecipes[keyOf(other)]?.some((route) => route.includes(k)),
        )
      )
        continue;
      const old = this.tracked.get(child);
      if (
        !old ||
        at - old.seen > 8 ||
        removed.filter((other) => keyOf(other) === k).length !== 1
      )
        continue;
      if (bundle && !bundle.parts.some((p) => keyOf(p.host) === k && p.owned))
        continue;
      via.push(old.name);
      purchase.events.push(...(old.memory?.events ?? []));
      purchase.lineage.push(...(old.memory?.lineage ?? []), old.name);
      const carry = (
        b: Pick<MemoryFact, "effect" | "source" | "curse">,
        i: number,
      ) => {
        purchase.seeds.push({
          color: old.colors[i],
          effect: b.effect,
          curse: b.curse,
          source: "Via " + old.name + " · " + b.source,
        });
      };
      for (const b of old.bindings) carry(b, b.index);
      for (const b of old.memory?.unassigned ?? []) carry(b, b.indices[0]);
    }
    if (bundle) {
      // If an ingredient was already owned, the displayed offer cannot add
      // a second copy of its old effect. Do not treat unrelated sales as parts.
      for (const part of bundle.parts) {
        const roll = part.roll;
        if (part.owned || removed.some((id) => keyOf(id) === keyOf(part.host)))
          continue;
        const partName = nameOf(part.host, library);
        if (
          !roll?.complete ||
          !roll.effect ||
          !grade[roll.tier] ||
          roll.curse === "unknown" ||
          (roll.curse === "full") !== (roll.tier === "Eldritch")
        )
          continue;
        purchase.lineage.push(partName);
        purchase.seeds.push({
          effect: roll.effect,
          curse: roll.curse,
          color: grade[roll.tier],
          source: "Recipe · " + partName,
        });
        event(
          purchase,
          quote!.at,
          "verified",
          partName + " showed " + roll.effect + ".",
        );
      }
    }
    purchase.events.sort((a, b) => a.at - b.at);
    purchase.lineage = distinct(purchase.lineage);
    event(
      purchase,
      at,
      via.length ? "upgraded" : "acquired",
      via.length
        ? via.join(" + ") + " upgraded to " + name + "."
        : name + " entered your inventory.",
    );
    return purchase;
  }
  step(
    rows: SocketItem[],
    frame: SocketFrame,
    positions: Positions,
    lib: Index,
    at: number,
  ): SocketItem[] {
    const ids = slots(positions, lib),
      before = this.lastIds ?? ids;
    const added = ids.filter(
      (id) => !before.includes(id) && ids.indexOf(id) === ids.lastIndexOf(id),
    );
    const removed = before.filter((id) => !ids.includes(id));
    for (const id of added)
      this.waiting.set(id, this.purchase(id, removed, added, lib, at));
    this.lastIds = ids;
    for (const [id, old] of this.tracked) {
      if (
        !ids.includes(id) ||
        ids.indexOf(id) !== ids.lastIndexOf(id) ||
        at - old.seen > 90
      )
        this.tracked.delete(id);
    }
    for (const [id, q] of this.waiting) {
      if (
        !ids.includes(id) ||
        at - q.at > 8 ||
        ids.indexOf(id) !== ids.lastIndexOf(id)
      )
        this.waiting.delete(id);
    }
    for (const [key, q] of this.quotes)
      if (ids.some((id) => keyOf(id) === key) || at - q.at > 12)
        this.quotes.delete(key);
    if (frame.focus === "other") this.quotes.clear();
    else {
      const bundles = frame.bundles ?? [];
      for (const b of bundles) {
        const key = keyOf(b.host);
        if (ids.some((id) => keyOf(id) === key)) continue;
        if (
          !recipeMatches(b) ||
          bundles.filter((x) => keyOf(x.host) === key).length !== 1
        ) {
          this.quotes.delete(key);
          continue;
        }
        const prev = this.quotes.get(key);
        const stamp = JSON.stringify(
          b.parts.map((p) => [
            p.host,
            !!p.owned,
            p.roll?.effect,
            p.roll?.tier,
            p.roll?.curse,
            !!p.roll?.complete,
          ]),
        );
        const consecutive =
          prev && at - prev.at <= 1.25 && prev.stamp === stamp;
        this.quotes.set(key, {
          at,
          stamp,
          bundle: b,
          count: consecutive ? prev.count + 1 : 1,
        });
      }
    }
    return rows.map((row) => {
      const old = this.tracked.get(row.host);
      const order = this.waiting.get(row.host);
      this.waiting.delete(row.host);
      const enriched = this.reconcile(row, old, order, at);
      this.tracked.set(row.host, enriched);
      return enriched;
    });
  }
  private reconcile(
    row: SocketItem,
    old: SocketItem | undefined,
    order: Purchase | undefined,
    at: number,
  ): SocketItem {
    const prev = old?.memory;
    const initial = prev ?? order;
    const memory: ItemMemory = {
      events: [...(initial?.events ?? [])],
      lineage: [...(initial?.lineage ?? [])],
      unassigned: [],
    };
    if (!initial)
      event(
        memory,
        at,
        "acquired",
        row.name + " first seen in gear slot " + (row.slot + 1) + ".",
      );
    if (old && old.slot !== row.slot)
      event(
        memory,
        at,
        "moved",
        row.name + " moved to gear slot " + (row.slot + 1) + ".",
      );
    const unchanged = (i: number) =>
      !!old &&
      old.colors.length === row.colors.length &&
      colorAt(old, i) === colorAt(row, i);
    const bindings = new Map<number, Binding>();
    let pool: MemoryFact[] = [];
    if (old) {
      for (const b of old.bindings) {
        const i = b.index;
        if (unchanged(i)) {
          bindings.set(i, b);
          continue;
        }
        // A disappearing border alone is not proof of the old positive bonus.
        // Require an immediately preceding read from the selection panel.
        const selected = prev?.events
          .slice()
          .reverse()
          .find(
            (e) =>
              e.kind === "verified" &&
              e.text ===
                "Socket " + (i + 1) + " · " + b.effect + " (Socket panel).",
          );
        if (
          b.curse === "attached" &&
          b.source === "Socket panel" &&
          selected &&
          at - selected.at <= 3 &&
          old.colors.length === row.colors.length &&
          old.colors[i] === row.colors[i] &&
          old.redRims.includes(i) &&
          !row.redRims.includes(i) &&
          row.colors.every((_, j) => i === j || unchanged(j)) &&
          b.effect.includes(" / ")
        ) {
          const effect = b.effect.split(" / ").slice(0, -1).join(" / ");
          bindings.set(i, {
            effect,
            index: i,
            curse: "none",
            source: "Cleanser · rim removed",
          });
          event(
            memory,
            at,
            "cleansed",
            "Socket " +
              (i + 1) +
              " lost its attached penalty. " +
              effect +
              " remains.",
          );
        } else
          event(
            memory,
            at,
            "changed",
            "Socket " + (i + 1) + " changed. Previous effect cleared.",
          );
      }
      pool = (prev?.unassigned ?? []).filter((f) => f.indices.every(unchanged));
    } else if (order) {
      const occupied = row.colors
        .map((_, i) => i)
        .filter((i) => row.colors[i] !== "empty");
      // An ambiguous color establishes the host only. Even a matching recipe
      // cannot identify which of two same-tier effects is in a specific socket.
      for (const signature of distinct(order.seeds.map(pattern))) {
        const seeds = order.seeds.filter((seed) => pattern(seed) === signature);
        const indices = occupied.filter((i) => colorAt(row, i) === signature);
        if (indices.length < seeds.length) continue;
        for (const { effect, curse, source } of seeds)
          pool.push({ effect, curse, source, indices });
      }
    }
    // A corroborated direct read takes precedence over any earlier estimate.
    for (const b of row.bindings) {
      const prior = bindings.get(b.index);
      if (
        !prior ||
        prior.effect !== b.effect ||
        prior.curse !== b.curse ||
        prior.source !== b.source
      )
        event(
          memory,
          at,
          b.source === "Observed placement" ? "placed" : "verified",
          "Socket " + (b.index + 1) + " · " + b.effect + " (" + b.source + ").",
        );
      bindings.set(b.index, b);
    }
    for (const set of distinct(pool.map((f) => f.indices.join(",")))) {
      const facts = pool.filter((f) => f.indices.join(",") === set);
      const indices = facts[0].indices.filter((i) => !bindings.has(i));
      for (const i of facts[0].indices) {
        const direct = bindings.get(i);
        if (!direct) continue;
        const match = facts.findIndex(
          (f) => f.effect === direct.effect && f.curse === direct.curse,
        );
        if (match >= 0) facts.splice(match, 1);
      }
      if (!facts.length || facts.length > indices.length) continue;
      if (indices.length === 1) {
        const { effect, source, curse } = facts[0];
        bindings.set(indices[0], { effect, source, curse, index: indices[0] });
      } else memory.unassigned.push(...facts.map((f) => ({ ...f, indices })));
    }
    const bound = [...bindings.values()].sort((a, b) => a.index - b.index);
    const all = [...bound, ...memory.unassigned];
    const curse = all.some((b) => b.curse === "attached")
      ? "attached"
      : all.some((b) => b.curse === "full")
        ? "full"
        : all.length === row.occupied &&
            all.length > 0 &&
            all.every((b) => b.curse === "none")
          ? "none"
          : "unknown";
    return {
      ...row,
      bindings: bound,
      effects: bound.map((b) => b.effect),
      memory,
      curse,
      source: distinct(all.map((b) => b.source)).join(" + ") || "HUD + GSI",
    };
  }
}
