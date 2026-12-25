// Plans the rest of a run, not only this shop. Two things were learned from
// recorded games: what a purchase does to the chance of winning, measured from
// the luck of what the shop offered, and how the shop draws its cards. The
// planner plays the coming shops forward many times and keeps the plan that
// ends best. Everything runs on this computer.
import fitted from "./run-model.json" with { type: "json" };

export type RunModel = {
  cards: number;
  columns: number;
  /** key, full price, every part it contains as indexes into this list */
  items: [string, number, number[]][];
  heroes: Record<string, number>;
  values: string;
  draw: string;
  /** First souvenirs, by key. */
  openers: string[];
  /** What a card adds beside the first souvenir, for a hero at a stage of the
   * run, and beside each item already owned. Steps of 0.05 points. */
  pairs: string;
  /** Each measured augment: its ability and its own win points. */
  augments: Record<string, [number, number]>;
  abilities: string[];
  /** Win points of an ability's augments with each first souvenir. */
  fits: string;
  /** What changes once an ability has none, one or more augments, by rarity. */
  again: number[][];
};
export type Run = {
  hero: string;
  round: number;
  gold: number;
  owned: string[];
  /** The first souvenir, by key. */
  opener?: string;
  /** Free slots that can hold an active item. */
  free?: number;
  /** Cards this run has already shown, by key. */
  seen?: Record<string, { round: number; bought?: boolean }>;
};
type State = {
  /** The first souvenir. */
  op: number;
  round: number;
  gold: number;
  owned: number[];
  last: Int8Array;
  took: Uint8Array;
  show: number[];
  /** Items that fit, counting any in the backpack. */
  cap?: number;
  /** Cards on show whose price or augments differ from the plain item. */
  tags?: Map<number, Tag>;
};
type Tag = { over: number; bonus: number; stays: boolean; poor?: boolean };
/** What this shop says about a card beyond the item itself. */
export type Card = {
  key: string;
  /** Bought once and takes no slot, such as a loose augment. */
  loose?: boolean;
  /** The price on the card. */
  cost?: number;
  /** Win points its augments add. */
  bonus?: number;
  /** False for limited offers, which are gone by the next shop. */
  pinnable?: boolean;
  /** Fine only as part of a longer plan, never just to spend gold. */
  poor?: boolean;
};
/** Shops that sell new cards. Rounds 4, 9 and 14 have none. */
export const shopRounds = [1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13];
// Middle of what a team earns on the way to each shop, and how far it swings.
const income: Record<number, [number, number]> = {
  1: [1020, 0.15],
  2: [1340, 0.24],
  3: [1560, 0.27],
  5: [2610, 0.28],
  6: [2240, 0.27],
  7: [2590, 0.31],
  8: [2880, 0.32],
  10: [3040, 0.3],
  11: [3400, 0.33],
  12: [3510, 0.35],
  13: [3160, 0.42],
};
// New cards beside whatever is still on show, out of twenty shops.
const fresh = [1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 5];
/** Predicted win points of an item came true by about this share on games that
 * did not teach them. */
const trust = 0.8;
/** Win points that 1,000 gold brings when spent like an average player. */
const spent = 1;
/** With this much gold and this few items, buying nothing is not advice. Players
 * who did ended about 3 points below their chance before the shop, and those
 * who bought a finished item slightly above it. */
const idle = { gold: 2500, free: 3 };

const stage = (r: number) => (r < 5 ? 0 : r < 9 ? 1 : 2);
const ints = (s: string) => {
  const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return new Int16Array(b.buffer);
};
const bytes = (s: string) =>
  Int8Array.from(atob(s), (c) => (c.charCodeAt(0) << 24) >> 24);
/** A small repeatable random source, so the same shop gives the same plan. */
export function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function runPlanner(
  model: RunModel,
  thrift = defaultThrift,
  seat = defaultSeat,
) {
  const nc = model.cards;
  const n = model.items.length;
  const nk = model.columns;
  const cost = model.items.map((i) => i[1]);
  const value = ints(model.values);
  const draw = ints(model.draw);
  const pairs = bytes(model.pairs);
  const openers = new Map(model.openers.map((k, i) => [k, i]));
  const no = model.openers.length;
  const byHero = nc * no;
  const byItem = byHero + nc * 99;
  const index = new Map(model.items.map((i, k) => [i[0], k]));
  const within = new Uint8Array(nc * n);
  const parted = model.items.map((i) => i[2].length > 0);
  model.items.forEach((i, x) => {
    if (x < nc) for (const p of i[2]) within[x * n + p] = 1;
  });

  /** Gold already sunk into parts of this card. */
  const covered = (x: number, owned: number[]) => {
    let c = 0;
    for (const h of owned) if (within[x * n + h]) c += cost[h];
    return c;
  };
  const price = (x: number, owned: number[]) =>
    Math.max(50, cost[x] - covered(x, owned));
  const pay = (s: State, x: number, owned: number[]) =>
    x >= n
      ? (s.tags?.get(x)?.over ?? 0)
      : Math.max(0, price(x, owned) + (s.tags?.get(x)?.over ?? 0));
  const gains = (
    hero: number,
    r: number,
    gold: number,
    s: State,
    owned: number[],
    x: number,
  ) =>
    (x >= n ? 0 : worth(hero, r, gold, owned, x, s.op)) +
    (s.tags?.get(x)?.bonus ?? 0);
  const coverBin = (c: number, x: number) => {
    const f = c / cost[x];
    return !c
      ? 0
      : f < 0.2
        ? 1
        : f < 0.35
          ? 2
          : f < 0.5
            ? 3
            : f < 0.7
              ? 4
              : f < 0.95
                ? 5
                : 6;
  };
  const goldBin = (g: number) =>
    g < 0.1
      ? 0
      : g < 0.25
        ? 1
        : g < 0.5
          ? 2
          : g < 0.75
            ? 3
            : g < 1
              ? 4
              : g < 2
                ? 5
                : 6;
  /** Which measured effects apply to this card right now. */
  function feats(
    hero: number,
    r: number,
    gold: number,
    owned: number[],
    x: number,
  ) {
    const c = covered(x, owned);
    const b = coverBin(c, x);
    const g = goldBin(gold / Math.max(50, cost[x] - c));
    const f = stage(r);
    const base = nc * 36;
    const end = base + nc * 3;
    return [
      x * 3 + f,
      nc * 3 + x * 33 + hero,
      base + x * 3 + (!b ? 0 : b < 4 ? 1 : 2),
      end + f * 7 + b,
      end + 21 + f * 7 + g,
    ];
  }
  /** Win points of buying this card, beyond what its price buys on average. */
  function worth(
    hero: number,
    r: number,
    gold: number,
    owned: number[],
    x: number,
    op = -1,
  ) {
    let v = 0;
    for (const j of feats(hero, r, gold, owned, x)) v += value[j];
    let p = pairs[byHero + (x * 33 + hero) * 3 + stage(r)];
    if (op >= 0) p += pairs[x * no + op];
    for (const h of owned) if (h < nc) p += pairs[byItem + x * nc + h];
    // Pairs are the thinnest part of the records, so they count for less.
    return (v / 1000 + (p / 20) * 0.6) * trust;
  }
  function buy(owned: number[], x: number) {
    if (x >= n) return owned;
    const out: number[] = [];
    for (const h of owned) if (!within[x * n + h]) out.push(h);
    out.push(x);
    return out;
  }

  const w = new Float64Array(nc);
  /** How strongly each card is favoured by the shop's draw right now. */
  function weights(hero: number, s: State) {
    const { round: r, gold: g, owned } = s;
    const f = stage(r);
    let fin = 0;
    let shard = 0;
    for (const h of owned) if (parted[h]) fin++;
    const sh = index.get("aghanims_shard");
    if (sh !== undefined && sh < nc && s.last[sh]) shard = 1;
    const k = 47 + f * 8;
    const v = [
      g / 2000 - 0.5,
      Math.min(g / 2000, 3) ** 2 * 0.3,
      Math.log((g + 100) / 1000),
      owned.length / 3 - 1,
      (owned.length / 6) ** 2,
      fin / 3 - 1,
      (fin / 4) ** 2,
      shard,
    ];
    let most = -Infinity;
    for (let x = 0; x < nc; x++) {
      const a = x * nk;
      let z = draw[a + r] + draw[a + 14 + hero];
      for (let i = 0; i < 8; i++) z += draw[a + k + i] * v[i];
      let c = 0;
      for (const h of owned) {
        z += draw[a + 71 + h];
        if (within[x * n + h]) c += cost[h];
      }
      const e = a + 71 + n;
      z += draw[e + coverBin(c, x)];
      z += draw[e + 7 + goldBin(g / Math.max(50, cost[x] - c))];
      const old = s.last[x]
        ? (s.took[x] ? 3 : 1) + (r - s.last[x] > 3 ? 1 : 0)
        : 0;
      z += draw[e + 14 + f * 5 + old];
      w[x] = z;
      if (z > most) most = z;
    }
    for (let x = 0; x < nc; x++) w[x] = Math.exp((w[x] - most) / 1000);
    for (const x of s.show) w[x] = 0;
  }
  /** Draw new cards. Each card carries its own luck, so plans that are being
   * compared meet the same shops wherever they can. */
  function deal(luck: Float64Array, count: number) {
    const out: number[] = [];
    const at: number[] = [];
    for (let x = 0; x < nc; x++) {
      if (!w[x]) continue;
      const t = luck[x] / w[x];
      let i = out.length;
      if (i === count && t >= at[i - 1]) continue;
      if (i === count) i--;
      while (i > 0 && at[i - 1] > t) {
        at[i] = at[i - 1];
        out[i] = out[i - 1];
        i--;
      }
      at[i] = t;
      out[i] = x;
    }
    return out;
  }

  /** The best set of cards to buy now when leftover gold is worth `keep`
   * win points per 1,000 above its average use. */
  function choose(hero: number, s: State, cards: number[], keep: number) {
    let best: number[] = [];
    let top = 0;
    const go = (
      from: number,
      gold: number,
      owned: number[],
      got: number[],
      sum: number,
    ) => {
      if (sum > top) {
        top = sum;
        best = [...got];
      }
      if (got.length === 5) return;
      for (let i = from; i < cards.length; i++) {
        const x = cards[i];
        const p = pay(s, x, owned);
        if (p > gold) continue;
        const next = buy(owned, x);
        if (next.length > Math.max(s.cap ?? 6, owned.length)) continue;
        const v =
          gains(hero, s.round, s.gold, s, owned, x) -
          (keep * p) / 1000 -
          Math.max(0, next.length - owned.length) * seat;
        got.push(x);
        go(i + 1, gold - p, next, got, sum + v);
        got.pop();
      }
    };
    go(0, s.gold, s.owned, [], 0);
    return best;
  }
  function apply(hero: number, s: State, cards: number[], bought: number[]) {
    let sum = 0;
    const open = s.gold;
    for (const x of cards) {
      s.last[x] = s.round;
      if (bought.includes(x)) s.took[x] = 1;
    }
    for (const x of bought) {
      sum += gains(hero, s.round, open, s, s.owned, x);
      s.gold -= pay(s, x, s.owned);
      s.owned = buy(s.owned, x);
    }
    s.show = cards;
    return sum;
  }
  /** The card most worth keeping on show: the best one that gold will reach. */
  function pinned(
    hero: number,
    s: State,
    cards: number[],
    bought: number[],
    next: number,
  ) {
    let best = -1;
    let top = 0;
    const gold = s.gold + (income[next]?.[0] ?? 0);
    for (const x of cards) {
      if (bought.includes(x) || pay(s, x, s.owned) > gold) continue;
      const v = gains(hero, next, gold, s, s.owned, x);
      if (v > top) {
        top = v;
        best = x;
      }
    }
    return best;
  }
  /** Win points from the shops after this one, played once with this luck. */
  function play(
    hero: number,
    from: State,
    pin: number,
    luck: Float64Array[],
    swing: number[],
    depth: number,
  ) {
    const s: State = {
      ...from,
      last: from.last.slice(),
      took: from.took.slice(),
    };
    const at = shopRounds.indexOf(s.round);
    // Only the pinned card keeps the price and augments seen now.
    const tag = s.tags?.get(pin);
    s.tags = tag && new Map([[pin, tag]]);
    let sum = 0;
    for (let i = at + 1; i < shopRounds.length && i <= at + depth; i++) {
      const r = shopRounds[i];
      const [m, d] = income[r];
      s.round = r;
      s.gold += m * Math.exp(d * swing[i]);
      weights(hero, s);
      const cards = deal(luck[i], fresh[Math.floor(luck[i][nc] * 20)]);
      if (pin >= 0) cards.unshift(pin);
      const got = choose(hero, s, cards, thrift[i]);
      sum += apply(hero, s, cards, got);
      const kept = pin;
      pin =
        i + 1 < shopRounds.length
          ? pinned(hero, s, cards, got, shopRounds[i + 1])
          : -1;
      if (pin !== kept) s.tags = undefined;
    }
    // Gold that is never spent brings nothing.
    return (
      sum - (at + depth >= shopRounds.length - 1 ? (s.gold / 1000) * spent : 0)
    );
  }
  /** Compare what could be bought and pinned now by playing the coming shops
   * after each choice, all with the same luck. */
  function decide(
    hero: number,
    s: State,
    cards: number[],
    luck: { l: Float64Array[]; s: number[] }[],
    depth = 11,
  ) {
    const at = shopRounds.indexOf(s.round);
    const next = shopRounds[at + 1];
    const sets: { got: number[]; now: number }[] = [];
    const go = (
      from: number,
      gold: number,
      owned: number[],
      got: number[],
      now: number,
    ) => {
      sets.push({ got: [...got], now });
      if (got.length === 5) return;
      for (let i = from; i < cards.length; i++) {
        const x = cards[i];
        const p = pay(s, x, owned);
        const own = buy(owned, x);
        if (p > gold || own.length > Math.max(s.cap ?? 6, owned.length))
          continue;
        got.push(x);
        go(
          i + 1,
          gold - p,
          own,
          got,
          now + gains(hero, s.round, s.gold, s, owned, x),
        );
        got.pop();
      }
    };
    go(0, s.gold, s.owned, [], 0);
    const options: {
      got: number[];
      now: number;
      pin: number;
      value: number;
    }[] = [];
    // Keep the most promising sets at several prices of gold.
    const kept = new Set<(typeof sets)[number]>();
    const after = (o: (typeof sets)[number]) => {
      let own = s.owned;
      let g = s.gold;
      for (const x of o.got) {
        g -= pay(s, x, own);
        own = buy(own, x);
      }
      return g;
    };
    const left = new Map(sets.map((o) => [o, after(o)]));
    for (const keep of [-1, 0, 0.7, 1.5])
      [...sets]
        .sort(
          (a, b) =>
            b.now - a.now + (keep * (left.get(b)! - left.get(a)!)) / 1000,
        )
        .slice(0, 3)
        .forEach((o) => kept.add(o));
    // Every card gets its best case, so it can be compared with going without.
    for (const x of cards) {
      const best = sets.reduce<(typeof sets)[number] | undefined>(
        (m, o) => (o.got.includes(x) && (!m || o.now > m.now) ? o : m),
        undefined,
      );
      if (best) kept.add(best);
    }
    for (const o of kept) {
      const t: State = { ...s, last: s.last.slice(), took: s.took.slice() };
      const now = apply(hero, t, cards, o.got);
      if (!next) {
        options.push({ ...o, pin: -1, value: now - (t.gold / 1000) * spent });
        continue;
      }
      const rest = cards
        .filter((x) => !o.got.includes(x) && s.tags?.get(x)?.stays !== false)
        .map((x) => ({
          x,
          v: gains(hero, next, t.gold + income[next][0], s, t.owned, x),
        }))
        .filter((y) => y.v > 0)
        .sort((a, b) => b.v - a.v)
        // Waiting with a card that fits now only leaves the hero weaker.
        .filter(
          (y) =>
            pay(s, y.x, t.owned) > t.gold ||
            buy(t.owned, y.x).length > Math.max(s.cap ?? 6, t.owned.length),
        )
        .slice(0, 2)
        .map((y) => y.x);
      for (const pin of rest.length ? rest : [-1]) {
        let sum = 0;
        for (const k of luck) sum += play(hero, t, pin, k.l, k.s, depth);
        options.push({ ...o, pin, value: now + sum / luck.length });
      }
    }
    options.sort((a, b) => b.value - a.value);
    if (
      !options[0].got.length &&
      s.gold >= idle.gold &&
      (s.cap ?? 6) - s.owned.length >= idle.free
    ) {
      const best = options.find(
        // An augment fills no slot, so it does not count as using the gold.
        (o) =>
          o.got.some((x) => x < n) && !o.got.some((x) => s.tags?.get(x)?.poor),
      );
      if (best) options.unshift(...options.splice(options.indexOf(best), 1));
    }
    return { ...options[0], options };
  }
  function start(run: Run): State {
    const last = new Int8Array(nc);
    const took = new Uint8Array(nc);
    for (const [k, v] of Object.entries(run.seen ?? {})) {
      const x = index.get(k);
      if (x === undefined || x >= nc) continue;
      last[x] = v.round;
      if (v.bought) took[x] = 1;
    }
    const owned = run.owned.flatMap((k) => index.get(k) ?? []);
    return {
      op: openers.get(run.opener ?? "") ?? -1,
      round: run.round,
      gold: run.gold,
      owned,
      cap: owned.length + (run.free ?? Math.max(0, 6 - owned.length)),
      last,
      took,
      show: [],
    };
  }
  const id = (k: string) => index.get(k) ?? -1;
  return {
    model,
    openers,
    fits: bytes(model.fits),
    index,
    id,
    nc,
    cost,
    price,
    feats,
    worth,
    decide,
    buy,
    weights,
    deal,
    w,
    choose,
    apply,
    pinned,
    play,
    start,
  };
}
/** What leftover gold is worth above its average use, shop by shop. */
export const defaultThrift = [2, 2, 2, 0.7, 0.7, 0.7, 0.7, 0, 0, 0, -spent];

let planner: ReturnType<typeof runPlanner> | undefined;
/** Swap in another fitted model. Tests use this to judge advice with values
 * the planner never saw. */
export function useRunModel(model: RunModel) {
  planner = runPlanner(model);
}
// Middle hero level at each shop, to tell which shop of the run this is.
const levels = [3, 4, 6, 8, 10, 12, 15, 17, 21, 24, 26];
export function shopRound(
  level: number | undefined,
  stage: string | undefined,
) {
  if (stage === "final") return 13;
  if (!level) return;
  const near = (rounds: number[]) =>
    rounds.reduce((a, b) => {
      const far = (r: number) =>
        Math.abs(levels[shopRounds.indexOf(r)] - level);
      return far(b) < far(a) ? b : a;
    });
  return near(stage === "boss" ? [3, 8] : shopRounds.slice(0, -1));
}
/** What a team usually earns before the shop after this one. */
export const nextIncome = (round: number) =>
  income[shopRounds[shopRounds.indexOf(round) + 1]]?.[0] ?? 0;
export type Outlook = {
  gain: number;
  pin: number;
  /** Part of the best plan found: bought now, or kept on show for later. */
  buy: boolean;
  hold: boolean;
};
const futures = 48;
/** How much better the rest of the run looks with each card than without it,
 * in points of win chance. `pin` says the same about keeping it on show. */
export function outlook(
  run: Run,
  cards: Card[],
  seed = 1,
): Map<string, Outlook> | undefined {
  planner ??= runPlanner(fitted as unknown as RunModel);
  const p = planner;
  const hero = p.model.heroes[run.hero];
  if (!hero || !shopRounds.includes(run.round)) return;
  const loose = cards.filter((c) => c.loose);
  const place = (c: Card) =>
    c.loose ? p.model.items.length + loose.indexOf(c) : p.id(c.key);
  const known = [...new Set(cards.map(place))].filter(
    (x) => (x >= 0 && x < p.nc) || x >= p.model.items.length,
  );
  if (!known.length) return;
  const roll = dice(seed + run.round * 101 + hero);
  const luck = Array.from({ length: futures }, () => ({
    l: shopRounds.map(() => {
      const a = Float64Array.from(
        { length: p.nc + 1 },
        () => -Math.log(1 - roll()),
      );
      a[p.nc] = roll();
      return a;
    }),
    s: shopRounds.map(() => (roll() + roll() + roll() - 1.5) * 2),
  }));
  const now = p.start(run);
  now.tags = new Map(
    cards.map((c) => {
      const x = place(c);
      const over =
        x < 0 || c.cost === undefined
          ? 0
          : c.loose
            ? c.cost
            : c.cost - p.price(x, now.owned);
      return [
        x,
        {
          over,
          bonus: c.bonus ?? 0,
          stays: c.pinnable !== false,
          poor: c.poor,
        },
      ] as const;
    }),
  );
  const { options } = p.decide(hero, now, known, luck);
  const most = (keep: (o: (typeof options)[number]) => boolean) =>
    options.reduce((m, o) => (keep(o) && o.value > m ? o.value : m), -Infinity);
  const out = new Map<string, Outlook>();
  for (const x of known) {
    const diff = (a: number, b: number) =>
      a === -Infinity || b === -Infinity ? 0 : a - b;
    out.set((p.model.items[x] ?? [loose[x - p.model.items.length].key])[0], {
      buy: options[0].got.includes(x),
      hold: options[0].pin === x,
      gain: diff(
        most((o) => o.got.includes(x)),
        most((o) => !o.got.includes(x)),
      ),
      pin: diff(
        most((o) => o.pin === x),
        most((o) => o.pin !== x),
      ),
    });
  }
  return out;
}

/** Win points a free item slot is worth: it can hold something better later. */
export const defaultSeat = 1;

// What an augment of each rarity costs as a card of its own, and what it adds
// to the price of a part.
const alone = [495, 990, 1584, 2400];
const onPart = [250, 500, 800, 1200];
// The records tell good augments from bad ones far better than they tell what
// an average one is worth. That is uncertain by about this much, so an augment
// has to be better than average by it.
const doubt = 0.5;
/** Win points of an augment beyond what its gold brings on average, measured in
 * recorded games. Undefined for augments that could not be measured, such as
 * those only offered to heroes with an Aghanim's Shard. */
export function augmentWorth(
  roll: { key: string; rarity: number; part?: boolean },
  opener: string | undefined,
  held: number,
) {
  planner ??= runPlanner(fitted as unknown as RunModel);
  const { model, openers, fits } = planner;
  const known = model.augments[roll.key];
  const r = Math.min(4, Math.max(1, roll.rarity)) - 1;
  if (!known) return;
  const op = openers.get(opener ?? "") ?? -1;
  return (
    known[1] -
    doubt +
    (op < 0 ? 0 : fits[known[0] * model.openers.length + op] / 20) +
    model.again[Math.min(2, held)][r] +
    (roll.part ? (alone[r] - onPart[r]) / 1000 : 0)
  );
}
