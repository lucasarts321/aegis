import { isInventoryOnly } from "./strategy.ts";
import { specials } from "./context.ts";
import { isSpecialOffer, scanCapacity } from "./special-shop.ts";
import { deferExtraTools, panel } from "./shop-layout.ts";
import { crumpyCosts } from "./crumpy.ts";
import type { Entry } from "./reference";

export type Word = { text: string; x: number; y: number; w: number; h: number };
export type Scan = {
  width: number;
  height: number;
  words: Word[];
  prices?: Word[];
  titles?: Word[];
  hud?: { width: number; height: number; rgba: string };
  socketWords?: Word[];
  componentWords?: Word[];
  statWords?: Word[];
  /** A closer read of ingredient prices and effect lines. */
  cardPrices?: Word[];
  cardWords?: Word[];
  beside?: { width: number; height: number; rgba: string };
  preview: string;
  /** Names a live frame, so its full-size picture can be saved. */
  captured?: number;
};
export type OfferRead = {
  id: string;
  name: string;
  x: number;
  y: number;
  confidence: number;
  price?: number;
  /** Bonus printed on this card. Never a prediction of a random roll. */
  effect?: string;
  /** Pin this main card to keep its component. */
  parent?: string;
  /** False if there is no identifiable pin control for this offer. */
  pinnable?: boolean;
};
export type Reading = {
  round: "shop" | "souvenir" | "unknown";
  offers: OfferRead[];
  warnings: string[];
  reliable: boolean;
  layout?: "panel";
  maxLives?: boolean;
  lives?: number;
  owned?: string[];
  /** The first souvenir picked, when the whole row was read. */
  first?: string;
  other?: string[];
  /** Cards on screen that could not be read in full, one line each. */
  unread?: string[];
  /** Main columns whose title or total is covered, with the total if legible. */
  hidden?: { x: number; total?: number }[];
};

// All geometry is in original OCR pixels, not the downscaled preview.
// The pictured game uses three 290-unit columns on a 1080-unit canvas.
// Do not infer a purchase from a price alone or from the inventory HUD.
type Run = { words: Word[]; key: string; x: number; y: number; h: number };
type Quote = {
  x: number;
  y: number;
  h: number;
  total: boolean;
  amount: number;
};
const cx = (w: Word) => w.x + w.w / 2;
const cy = (w: Word) => w.y + w.h / 2;
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const entryId = (e: Entry) => [e.collection, e.kind, e.key].join("/");
// Eldritch components show a single signed stat with no ability heading.
// Bind it only to a priced component in this frame, never a parent recipe.
function readEldritch(scan: Scan, offers: OfferRead[]) {
  const badges = scan.words.filter((w) => /^eldritch$/i.test(w.text));
  if (!badges.length) return;
  const k = 611 / scan.height;
  for (const o of offers) {
    if (o.effect || o.y * k < 164 || (o.x - scan.width / 2) * k > 100) continue;
    const dx = (w: Word) => (cx(w) - o.x) * k;
    const dy = (w: Word) => (cy(w) - o.y) * k;
    if (!badges.some((b) => Math.abs(dx(b)) < 6 && Math.abs(dy(b) - 65) < 3))
      continue;
    const field = scan.words.filter((w) => Math.abs(dx(w) + 11) < 56);
    if (field.some((w) => Math.abs(dy(w) - 29) < 4)) continue;
    const line = field
      .filter((w) => Math.abs(dy(w) - 40) < 3)
      .sort((a, b) => a.x - b.x);
    if (!line.length || Math.abs((line[0].x - o.x) * k + 65) > 4) continue;
    const text = line
      .map((w) => w.text)
      .join(" ")
      .toLowerCase()
      .replace(/[−–]/g, "-");
    const m =
      /^([a-z]+(?: [a-z]+){0,3})\s*:\s*([+-][1-9]\d{0,3}(?:\.\d)?%?)$/.exec(
        text,
      );
    // Higher shop prices are the only penalty with a plus sign.
    if (m && (m[1] === "shop item cost") === m[2].startsWith("+"))
      o.effect = m[1][0].toUpperCase() + m[1].slice(1) + " " + m[2];
  }
}
function run(words: Word[]): Run {
  const left = words[0].x,
    last = words[words.length - 1];
  return {
    words,
    key: key(words.map((w) => w.text).join("")),
    x: (left + last.x + last.w) / 2,
    y: words.reduce((v, w) => v + cy(w), 0) / words.length,
    h: Math.max(...words.map((w) => w.h)),
  };
}
function group(scan: Scan) {
  const words = scan.words
    .filter(
      (w) =>
        w.w > 0 &&
        w.h > 0 &&
        cx(w) >= 0 &&
        cx(w) <= scan.width &&
        cy(w) >= 0 &&
        cy(w) <= scan.height &&
        w.text.trim(),
    )
    .sort((a, b) => cy(a) - cy(b));
  const lines: Word[][] = [];
  for (const w of words) {
    const line = lines.at(-1);
    if (
      !line ||
      Math.abs(cy(w) - cy(line[0])) > Math.max(line[0].h, w.h) * 0.52
    )
      lines.push([w]);
    else line.push(w);
  }
  const runs: Run[] = [];
  for (const words of lines) {
    words.sort((a, b) => a.x - b.x);
    let start = 0;
    for (let i = 1; i <= words.length; i++) {
      const prev = words[i - 1],
        current = words[i];
      if (
        !current ||
        current.x - prev.x - prev.w > Math.max(current.h, prev.h) * 2.15
      ) {
        runs.push(run(words.slice(start, i)));
        start = i;
      }
    }
  }
  return runs;
}

// OCR spelling corrections are tentative. Never silently correct a digit,
// a thousand separator or a percentage in a price.
function amount(s: string) {
  const match =
    /^(?:total\s*:?\s*)?(\d{2,6}|\d{1,3}[,\u2009\u202f]\d{3})(?:\s*gold)?$/i.exec(
      s.trim(),
    );
  if (!match) return;
  const n = Number(match[1].replace(/\D/g, ""));
  if (n > 0 && match[1][0] !== "0") return n;
}
function near(a: string, b: string) {
  if (a.length > b.length) return near(b, a);
  if (b.length - a.length > 1 || a.length < 6) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1);
}
function index(entries: Entry[], hero: string, round: Reading["round"]) {
  const names = new Map<string, Entry[]>();
  const add = (label: string, e: Entry) => {
    const k = key(label);
    if (!k) return;
    const list = names.get(k) ?? [];
    if (
      list.length &&
      list[0].collection === "midway" &&
      e.collection === "dota"
    )
      return;
    // Dagon and Necronomicon keep one name for every level. The shop sells
    // the first one, so a second level must not make the name ambiguous.
    const base = /^(.+)_[2-9]$/.exec(e.key)?.[1];
    if (base && list.some((x) => x.kind === e.kind && x.key === base)) return;
    if (!list.some((x) => entryId(x) === entryId(e))) list.push(e);
    names.set(k, list);
  };
  const blocked = new Set(
    entries.filter(isInventoryOnly).map((e) => key(e.name)),
  );
  for (const e of [...entries].sort(
    (a, b) => Number(a.collection === "dota") - Number(b.collection === "dota"),
  )) {
    if (
      e.kind === "hero" ||
      e.kind === "upgrade" ||
      e.category === "Recipe" ||
      (e.kind === "item" && blocked.has(key(e.name)))
    )
      continue;
    if (round === "souvenir" && e.kind !== "souvenir") continue;
    if (e.kind === "ability" && (!hero || e.hero !== hero)) continue;
    if (e.collection === "dota" && e.kind !== "item") continue;
    add(e.name, e);
    if (e.key === "dark_carnival_life_pickup") add("Lives", e);
    if (e.category === "Antique" && e.name.includes("(level"))
      add(e.name.split("(")[0], e);
  }
  // Only the virtual quote can be bought. Keep raw inventory tools out of
  // recipe matching and out of the free souvenir pool.
  if (round === "shop")
    for (const e of specials(entries)) if (isSpecialOffer(e)) add(e.name, e);
  return names;
}
function matchName(part: Run, names: Map<string, Entry[]>) {
  const { words } = part;
  let begin = 0,
    end = words.length;
  // An OCR line may include a price, discount or the +1 decoration for a life.
  const edge = (w: Word) =>
    amount(w.text) !== undefined ||
    /^([+-]1|[-–]?\d+%|off|gold|[|•])$/i.test(w.text);
  while (begin < end && edge(words[begin])) begin++;
  while (begin < end && edge(words[end - 1])) end--;
  if (begin >= end) return;
  const title = run(words.slice(begin, end));
  if (title.key.length < 3) return;
  let matches = names.get(title.key);
  let confidence = 1;
  if (!matches && title.key.length >= 6) {
    const similar = Array.from(names.keys()).filter((k) => near(k, title.key));
    if (similar.length === 1) matches = names.get(similar[0]);
    confidence = 0.72;
  }
  if (!matches) return;
  return {
    title,
    entry: matches[0],
    confidence: matches.length === 1 ? confidence : 0.62,
  };
}

export function recognize(scan: Scan, entries: Entry[], hero: string): Reading {
  const empty: Reading = {
    round: "unknown",
    offers: [],
    warnings: [],
    reliable: false,
  };
  if (!(scan.width > 0 && scan.height > 0) || !scan.words.length) return empty;
  const runs = group(scan);
  const has = (re: RegExp) => runs.some((r) => re.test(r.key));
  const reroll = has(/rerollshop/),
    limited = has(/^limitedtimeoffers?$/);
  const totalLabels = runs.filter((r) => /^total/.test(r.key));
  const totalCount = totalLabels.length;
  const shop =
    reroll ||
    limited ||
    (totalCount > 0 && has(/^shop$|^itemshop$|^shopoffers$/)) ||
    (totalCount > 1 && has(/^lives$|^augments$/));
  const prize = runs.find((r) =>
    /^(?:select|pick|choose)(?:a|an|one|your|1)?(?:free)?souvenirs?$|^souvenir(?:selection|choice|choices|pick)$/.test(
      r.key,
    ),
  );
  const crumpy = has(/^crumpy$/);
  const mixed =
    crumpy &&
    has(/^chooseyourreward$/) &&
    has(/^(common|uncommon|rare|epic|legendary)?souveniraugment$/);
  const choice =
    prize ??
    (mixed ? runs.find((r) => r.key === "chooseyourreward") : undefined);
  if (shop && choice)
    return { ...empty, warnings: ["Conflicting shop and souvenir headers."] };
  if (!shop && !choice) return empty;
  const round = choice ? "souvenir" : "shop";
  const names = index(entries, hero, round);
  if (round === "shop") {
    const layout = panel(scan, names, hero);
    if (layout) {
      readEldritch(scan, layout.offers);
      return layout;
    }
  }
  const warnings = new Set<string>();
  const notes = (s: string) => warnings.add(s);
  const hits = runs
    .flatMap((block) => {
      const hit = matchName(block, names);
      return hit ? [hit] : [];
    })
    .filter((h) => !choice || h.title.y > choice.y + choice.h * 0.5)
    .filter((h) => {
      if (!isSpecialOffer(h.entry)) return true;
      // Outside the calibrated panel, require an exact name explicitly
      // under the limited-offer heading. Tooltips can contain the same name.
      return (
        h.confidence === 1 &&
        runs.some(
          (r) =>
            /^limitedtimeoffers?$/.test(r.key) &&
            Math.abs(r.x - h.title.x) < scan.height * 0.14 &&
            h.title.y > r.y &&
            h.title.y - r.y < scan.height * 0.23,
        )
      );
    });
  // A damaged card title can be recovered only with a matching title
  // suffix AND an independent, unique description on the same Crumpy card.
  const describes = (title: Run, e: Entry) => {
    const text = key(e.description ?? "").slice(0, 25);
    return (
      text.length === 25 &&
      runs
        .filter(
          (r) =>
            Math.abs(r.x - title.x) < scan.height * 0.13 &&
            r.y > title.y &&
            r.y < title.y + scan.height * 0.14,
        )
        .sort((a, b) => a.y - b.y)
        .map((r) => r.key)
        .join("")
        .includes(text)
    );
  };
  // The same evidence settles a title that is off by a letter or two.
  if (crumpy && choice)
    for (const h of hits)
      if (h.confidence < 0.94 && describes(h.title, h.entry))
        h.confidence = 0.94;
  if (crumpy && choice && hits.length < 3) {
    for (const title of runs.filter(
      (t) =>
        t.y > choice.y + scan.height * 0.04 &&
        t.y < choice.y + scan.height * 0.085 &&
        t.key.length >= 8,
    )) {
      if (hits.some((h) => Math.abs(h.title.x - title.x) < scan.height * 0.1))
        continue;
      const possible = entries.filter(
        (e) =>
          e.kind === "souvenir" &&
          e.pool?.includes(hero) &&
          key(e.name).endsWith(title.key.slice(-6)) &&
          describes(title, e),
      );
      if (possible.length === 1)
        hits.push({ title, entry: possible[0], confidence: 0.94 });
    }
  }
  const quotes: Quote[] = [];
  const totals = runs.filter((r) => r.key === "total");
  for (const r of runs) {
    // A balance, clock, reroll cost, health count or ability stat is not an offer.
    if (
      /(?:^gold|goldavailable|balance|reroll|owned|remaining|level|costper|currentgold)/.test(
        r.key,
      )
    )
      continue;
    for (const w of r.words) {
      const n = amount(w.text);
      if (n === undefined) continue;
      const x = cx(w),
        y = cy(w);
      const total =
        r.key.startsWith("total") ||
        totals.some(
          (label) =>
            x > label.x &&
            x - label.x < scan.height * 0.1 &&
            Math.abs(label.y - y) < w.h * 0.75,
        );
      if (
        !total &&
        !r.words.every(
          (a) => amount(a.text) !== undefined || /^gold$|^[|•]$/i.test(a.text),
        ) &&
        !hits.some((h) => r.words.includes(h.title.words[0]))
      )
        continue;
      quotes.push({ x, y, total, amount: n, h: w.h });
    }
  }
  const selected: OfferRead[] = [];
  // Promote only a title in the reward row. A description may mention a
  // random roll but cannot identify a specific result or a target relic.
  if (mixed && choice) {
    const cards = runs.filter(
      (t) =>
        t.y > choice.y + scan.height * 0.04 &&
        t.y < choice.y + scan.height * 0.085 &&
        /^(common|uncommon|rare|epic|legendary)?souveniraugment$/.test(t.key),
    );
    if (cards.length === 1) {
      const card = cards[0];
      const rarity = /^(rare|legendary)souveniraugment$/.exec(card.key)?.[1];
      selected.push({
        id: "midway/upgrade/random_" + (rarity ?? "unknown"),
        name:
          (rarity ? rarity[0].toUpperCase() + rarity.slice(1) : "Random") +
          " souvenir augment",
        confidence: 1,
        x: card.x,
        y: card.y,
      });
    }
  }
  const used = new Set<Quote>();
  const itemCount = hits.filter(
    (h) => h.entry.kind === "item" && h.entry.category !== "Revive",
  ).length;
  if (round === "shop" && !reroll && !limited && totalCount < 2)
    notes("Check that this is the Midway shop.");
  const totalRows = new Set<Quote>();
  const mainCards: OfferRead[] = [];
  for (const hit of hits) {
    const { entry: e, title: t } = hit;
    const row: OfferRead = {
      id: entryId(e),
      name: e.name,
      ...(isSpecialOffer(e) ? { pinnable: false } : {}),
      x: t.x,
      y: t.y,
      confidence: hit.confidence,
    };
    if (
      (e.hero && e.hero !== hero) ||
      (round === "souvenir" && e.pool?.length && !e.pool.includes(hero))
    )
      row.confidence = Math.min(0.66, row.confidence);
    if (e.category === "Revive" && has(/^atmaxlives$/)) continue;
    if (round === "shop") {
      const adjacent = quotes.filter((q) => {
        const dy = q.y - t.y,
          dx = Math.abs(q.x - t.x),
          lineHeight = Math.max(t.h, q.h);
        return (
          (Math.abs(dy) < lineHeight * 0.6 &&
            q.x > t.x &&
            dx < scan.height * 0.165) ||
          (dy > 0 && dy < scan.height * 0.2 && dx < scan.height * 0.105)
        );
      });
      const totals = adjacent.filter((q) => q.total);
      // A mistyped or obscured total must never inherit a component price
      // farther down the same column. Leave the amount for review instead.
      const hasTotal = totalLabels.some(
        (label) =>
          Math.abs(label.x - t.x) < scan.height * 0.11 &&
          label.y > t.y &&
          label.y - t.y < scan.height * 0.2,
      );
      const options = totals.length || hasTotal ? totals : adjacent;
      if (options.length === 1 && !used.has(options[0])) {
        const q = options[0];
        row.price = q.amount;
        if (q.total) {
          totalRows.add(q);
          mainCards.push(row);
        }
        used.add(q);
        if (!q.total && q.y - t.y > scan.height * 0.155)
          row.confidence = Math.min(row.confidence, 0.75);
      } else {
        row.confidence = Math.min(row.confidence, 0.58);
        notes(
          options.length
            ? `Check the competing prices for ${e.name}.`
            : `Enter the displayed cost for ${e.name}.`,
        );
      }
    }
    if (
      row.confidence < 0.9 &&
      (row.price !== undefined || round === "souvenir")
    )
      notes(`Confirm ${e.name} against the screen.`);
    if (selected.some((s) => s.id === row.id)) {
      notes(`Multiple matches for ${e.name}. Check the offer.`);
      continue;
    }
    selected.push(row);
  }
  if (round === "shop") {
    if (
      quotes.some((q) => q.total && !totalRows.has(q)) ||
      totalRows.size < totalCount
    )
      notes("Some shop totals have no matching item.");
    if (totalRows.size < 3)
      notes("Check the main shop totals before applying.");
    if (mainCards.length > 1) {
      const spread =
        Math.max(...mainCards.map((r) => r.y)) -
        Math.min(...mainCards.map((r) => r.y));
      if (spread > scan.height * 0.06)
        notes("The main shop titles do not form one row.");
    }
    if (itemCount < 2) notes("Too few items were read to confirm this shop.");
    if (limited) {
      const heading = runs.find((r) => /^limitedtimeoffers?$/.test(r.key))!;
      if (
        !selected.some(
          (s) =>
            Math.abs(s.x - heading.x) < 0.14 * scan.height &&
            s.y > heading.y &&
            s.y - heading.y < scan.height * 0.23 &&
            !s.id.endsWith("/dark_carnival_life_pickup"),
        )
      )
        notes("Check the limited offer and any discounts.");
    }
  } else {
    if (crumpy && prize && !crumpyCosts(scan, selected, prize.y, true))
      notes("Check the starting souvenir costs before choosing.");
    if (mixed && (!choice || !crumpyCosts(scan, selected, choice.y)))
      notes(
        "Confirm the random souvenir augment and its tradeoff. The roll is unknown until you choose.",
      );
    if (selected.length !== 3) notes("Check the number of souvenir choices.");
    if (selected.length > 1) {
      const spread =
        Math.max(...selected.map((s) => s.y)) -
        Math.min(...selected.map((s) => s.y));
      const aligned = selected.every((s) =>
        selected.every(
          (t) => t === s || Math.abs(s.x - t.x) > scan.height * 0.12,
        ),
      );
      if (spread > scan.height * 0.052 || !aligned)
        notes("The souvenir titles do not form one row.");
    }
  }
  selected.sort(
    (a, b) =>
      Math.round((a.y / scan.height) * 25) -
        Math.round((b.y / scan.height) * 25) || a.x - b.x,
  );
  const other = deferExtraTools(selected);
  if (selected.length > scanCapacity(selected))
    notes("Too many offers to apply at once.");
  return {
    round,
    offers: selected.slice(0, scanCapacity(selected)),
    ...(other.length && { other }),
    warnings: [...warnings],
    reliable:
      !warnings.size &&
      selected.length > 0 &&
      selected.every((s) => s.confidence >= 0.9),
  };
}
