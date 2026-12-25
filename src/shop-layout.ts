import type { Entry } from "./reference";
import type { Word, Scan, Reading, OfferRead } from "./vision";
import { priceRarity } from "./part-price.ts";
import {
  isSpecialOffer,
  scanCapacity,
  isToolId,
  TOOL_OFFERS,
} from "./special-shop.ts";

// The game scales the four columns with viewport height and centres the panel.
// Coordinates use a 611-high reference grid so ultrawide margins are ignored.
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// Augments that work on any item, not on one ability.
const genericRolls = new Map([
  ["itembasestats", { key: "item_stats", name: "Item Base Stats" }],
  ["itemactiveability", { key: "item_active", name: "Item Active Ability" }],
]);
type Box = { x: number; y: number; h: number; w: number; text: string };
type Names = Map<string, Entry[]>;
type Card = Pick<Entry, "collection" | "kind" | "key" | "name">;
// Allow three extra specials without replacing an existing item, recipe
// component or life with a newly detected tool. Keep the overflow visible.
export function deferExtraTools(offers: OfferRead[]) {
  const other: string[] = [];
  let tools = offers.filter((o) => isToolId(o.id)).length;
  for (let i = offers.length - 1; tools > TOOL_OFFERS && i >= 0; i--) {
    const o = offers[i];
    const [collection, kind, key] = o.id.split("/");
    if (collection !== "midway" || !isSpecialOffer({ kind, key })) continue;
    offers.splice(i, 1);
    tools--;
    other.unshift(o.name + " · " + (o.price ?? "check price"));
  }
  return other;
}
function mapBoxes(scan: Scan, words: Word[]) {
  const k = 611 / scan.height;
  return words
    .map((w) => ({
      text: w.text,
      x: (w.x + w.w / 2 - scan.width / 2) * k + 730,
      y: (w.y + w.h / 2) * k,
      h: w.h * k,
      w: w.w * k,
    }))
    .filter((b) => b.x >= 380 && b.x < 1078 && b.y >= 58 && b.y < 490)
    .sort((a, b) => a.x - b.x);
}
function quoted(s: string) {
  const m = /^(?:total:?)?(\d{2,4}|\d{1,2}[,.]\d{3})[•·]*$/i.exec(s.trim());
  if (!m || m[1].startsWith("0")) return;
  const n = Number(m[1].replace(/[,.]/g, ""));
  return n >= 50 && n <= 15000 ? n : undefined;
}
const row = (words: Box[], x: number, y: number, dx: number, dy: number) =>
  words.filter((b) => Math.abs(b.x - x) < dx && Math.abs(b.y - y) < dy);
function label(words: Box[], names: Names, kinds: string[]) {
  const s = key(words.map((w) => w.text).join(""));
  if (!s) return;
  const candidates = names.get(s)?.filter((e) => kinds.includes(e.kind));
  if (candidates?.length === 1) return candidates[0];
}
// A pin tooltip or the cursor often covers one end of a title. What is left
// names the item only when it fits exactly one, and it has to be long enough
// not to be a different, shorter item.
function partOfTitle(words: Box[], names: Names) {
  const tooltip = words.findIndex((w) => /^pin(?:ned)?$/i.test(w.text));
  const s = key(
    (tooltip < 0 ? words : words.slice(0, tooltip)).map((w) => w.text).join(""),
  );
  if (s.length < 7) return;
  const found = new Map<string, Entry>();
  for (const [name, list] of names) {
    const e = list.length === 1 && list[0].kind === "item" ? list[0] : null;
    if (e && (name.startsWith(s) || name.endsWith(s) || oneLetterOff(s, name)))
      found.set(e.collection + "/" + e.key, e);
  }
  return found.size === 1 ? [...found.values()][0] : undefined;
}
function oneLetterOff(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0,
    j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (
    j < Math.min(a.length, b.length) - i &&
    a[a.length - 1 - j] === b[b.length - 1 - j]
  )
    j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}
// Compare the two effect lines separately. Some longer labels wrap the
// number onto line two. Never infer a magnitude from rarity or the cost.
const signed = /^[+-]\d{1,4}(?:\.\d{1,2})?%?$/;
function effects(
  words: Box[],
  x: number,
  y: number,
  penalty = false,
  closer: Box[] = [],
  lost: () => void = () => {},
) {
  const line = (dy: number, source = words) =>
    row(source, x, y + dy, 55, 3.5)
      .map((b) => b.text)
      .join(" ")
      .trim()
      .replace(/[−–]/g, "-");
  // Small percentages can vanish in the full-screen read. Take the value from
  // the closer read only when it shows the same label on the same line.
  const complete = (dy: number) => {
    const text = line(dy),
      again = line(dy, closer);
    // A number on its own line belongs to the label above it.
    if (!text) return signed.test(again) ? again : "";
    if (!/:$/.test(text)) return text;
    const cut = again.lastIndexOf(" ");
    return cut > 0 &&
      key(again.slice(0, cut)) === key(text) &&
      signed.test(again.slice(cut + 1))
      ? text + again.slice(cut)
      : text;
  };
  const first = complete(0),
    below = penalty ? "" : complete(8),
    wrapped = /:$/.test(below) ? complete(16) : "",
    second = signed.test(wrapped) ? below + " " + wrapped : below;
  const labels =
    signed.test(second) && /:$/.test(first)
      ? [first + " " + second]
      : [first, second];
  const found: string[] = [];
  for (const text of labels) {
    const m =
      /^([A-Za-z]+(?: [A-Za-z]+){0,4})\s*:\s*([+-]\d{1,4}(?:\.\d{1,2})?%?)?$/.exec(
        text,
      );
    if (!m || (!m[2] && penalty)) continue;
    const title = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    found.push(title + (m[2] ? " " + m[2] : ""));
  }
  // A label without its number makes the known half look worthless. Keep the
  // half that was read and let the caller say that the rest is missing.
  const known = found.filter((t) => /\d/.test(t));
  if (known.length < found.length) lost();
  return (known.length ? known : found).join(" / ");
}
// The closer read of an ingredient price keeps only gold and red digits, so the
// crossed-out old price is gone. It can end in part of the coin icon. Broken
// digits never become a price.
function closerPrice(prices: Box[], words: Box[], x: number, y: number) {
  const line = (b: Box[]) => row(b, x - 7, y + 10.8, 48, 5);
  const found = line(prices);
  let digits = found.filter((b) => /\d/.test(b.text));
  // One price can come back in two pieces that touch: "1 *650", "3 51".
  const [a, b] = digits;
  if (digits.length === 2 && b.x - b.w / 2 - a.x - a.w / 2 < 3) {
    const tail = b.text.replace(/^[*'•]/, ",").replace(/[*.e•]+$/, "");
    if (
      (/^[1-9]\d?$/.test(a.text) && /^[,.]\d{3}$/.test(tail)) ||
      /^[1-9]\d{2}$/.test(a.text + tail)
    )
      digits = [{ ...b, text: a.text + tail }];
  }
  let text = digits[0]?.text.replace(/[*.e•]+$/, "") ?? "";
  // The zeros of a round thousand are sometimes read as letters. B is left
  // out because it can also be an 8.
  if (
    /^[1-9]$/.test(text) &&
    [...found, ...line(words)].some(
      (b) =>
        /^[,.]?[0oOQD]{3}$/.test(b.text) &&
        b.x > digits[0].x &&
        b.x - b.w / 2 - digits[0].x - digits[0].w / 2 < 6,
    )
  )
    text += ",000";
  const whole =
    digits.length === 1 && /^(?:[1-9]\d{2,3}|[1-9]\d?[,.]\d{3})$/.test(text);
  return {
    shown: found.length > 0,
    box: whole ? { ...digits[0], text } : undefined,
  };
}
// What an augment adds to the price of a part, by rarity. Only an exact fit
// counts: a "shop item cost" penalty raises every price by a few percent.
function pricedAugment(item: string, price = 0) {
  return !!priceRarity(item, price, { slack: 1 });
}
const rarity = /^(?:common|uncommon|rare|epic|legendary|mythic|eldritch)$/;
// An augment prints one to four effect lines, then its rarity, then an optional
// penalty. The rarity row moves down with every extra line, so find it first.
function augmentText(
  words: Box[],
  closer: Box[],
  x: number,
  y: number,
  lost: () => void,
) {
  const near = (b: Box) => Math.abs(b.x - x) < 57;
  const badge = words.find(
    (b) =>
      rarity.test(key(b.text)) &&
      Math.abs(b.x - x - 11) < 8 &&
      b.y - y > 15 &&
      b.y - y < 50,
  );
  if (!badge)
    return {
      effect: effects(words, x, y, false, closer, lost),
      penalty: effects(words, x, y + 38, true),
    };
  const lines = (source: Box[]) => {
    const rows: Box[][] = [];
    for (const b of source
      .filter((b) => near(b) && b.y > y - 4 && b.y < badge.y - 4)
      .sort((a, b) => a.y - b.y)) {
      const last = rows.at(-1);
      if (last && b.y - last[0].y < 4) last.push(b);
      else rows.push([b]);
    }
    return rows
      .map((r) => r.sort((a, b) => a.x - b.x))
      .filter((r) => Math.abs(r[0].x - r[0].w / 2 - (x - 54)) < 5);
  };
  // The sign of a light blue number is white, so it can be all that was read.
  const text = (r: Box[]) =>
    r
      .map((b) => b.text)
      .filter((t) => !/^[+-]$/.test(t))
      .join(" ")
      .trim()
      .replace(/[−–]/g, "-")
      .replace(/([A-Za-z])-(?=[A-Za-z])/g, "$1");
  const plain = lines(words),
    second = lines(closer);
  const all = plain.map((r) => {
    const t = text(r);
    if (!/[:.]$/.test(t)) return t;
    const label = t.replace(/[:.]$/, ":");
    const again = second.find((q) => Math.abs(q[0].y - r[0].y) < 3.5);
    const cut = again ? text(again).lastIndexOf(" ") : -1;
    return cut > 0 &&
      key(text(again!).slice(0, cut)) === key(t) &&
      signed.test(text(again!).slice(cut + 1))
      ? label + text(again!).slice(cut)
      : label;
  });
  // A number on a line of its own that only the closer read has.
  for (const r of second) {
    const i = plain.findIndex((p) => p[0].y > r[0].y - 4);
    if (!signed.test(text(r))) continue;
    if (i < 0) all.push(text(r));
    else if (plain[i][0].y - r[0].y > 4) all.splice(i, 0, text(r));
  }
  const joined: string[] = [];
  for (const t of all) {
    const last = joined.at(-1);
    if (last && (!last.includes(":") || (/:$/.test(last) && signed.test(t))))
      joined[joined.length - 1] = last + " " + t;
    else joined.push(t);
  }
  const label = "([A-Za-z]+(?:[ /][A-Za-z]+){0,6})\\s*:\\s*";
  const found: string[] = [];
  for (const t of joined) {
    const m = new RegExp(
      "^" + label + "([+-]\\d{1,4}(?:\\.\\d{1,2})?%?)$",
    ).exec(t);
    if (m)
      found.push(
        m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + " " + m[2],
      );
    else lost();
  }
  if (!found.length) lost();
  const under = row(words, x, badge.y + 16, 55, 4);
  const penalty = under.length ? effects(words, x, badge.y + 16, true) : "";
  // The penalty strip has a colon after its label. Other text is the price.
  if (!penalty && under.some((b) => /[A-Za-z]{2}.*:$/.test(b.text))) lost();
  return { effect: found.join(" / "), penalty };
}
// Two letters of a long ability name are often misread ("DAROIESS"). Only this
// hero's abilities and the souvenirs can stand there, so the closest name is
// safe when no other one is nearly as close.
function abilityName(words: Box[], names: Names, kinds: string[]) {
  const exact = label(words, names, kinds);
  if (exact) return exact;
  const s = key(words.map((w) => w.text).join(""));
  if (s.length < 7) return;
  const close = [...names]
    .filter(([, l]) => l.filter((e) => kinds.includes(e.kind)).length === 1)
    .map(([n, l]) => ({
      e: l.find((e) => kinds.includes(e.kind))!,
      off: distance(s, n),
      most: Math.floor(n.length / 5),
    }))
    .sort((a, b) => a.off - b.off);
  if (close[0] && close[0].off <= close[0].most)
    if (!close[1] || close[1].off - close[0].off > 2) return close[0].e;
}
function distance(a: string, b: string) {
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++)
      now[j] = Math.min(
        last[j] + 1,
        now[j - 1] + 1,
        last[j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
    last = now;
  }
  return last[b.length];
}
function componentEffect(
  words: Box[],
  names: Names,
  x: number,
  y: number,
  closer: Box[],
  lost: () => void,
) {
  // The component card starts with its title and price. An attached ability
  // name starts farther left, 29 grid units below the component title.
  const header = row(words, x - 11, y + 29, 57, 3.5);
  const attached = words.some(
    (b) =>
      rarity.test(key(b.text)) &&
      key(b.text) !== "eldritch" &&
      Math.abs(b.x - x) < 8 &&
      b.y - y > 58 &&
      b.y - y < 92,
  );
  if (
    !header.length ||
    Math.abs(header[0].x - header[0].w / 2 - (x - 65)) > 6
  ) {
    if (attached && header.length) lost();
    return;
  }
  const ability =
    label(header, names, ["ability", "souvenir", "upgrade"]) ??
    abilityName(header, names, ["ability", "souvenir"]) ??
    genericRolls.get(key(header.map((b) => b.text).join("")));
  if (!ability) {
    if (attached) lost();
    return;
  }
  if (
    "kind" in ability &&
    ability.kind === "upgrade" &&
    ability.key !== "support_all"
  )
    return;
  const { effect, penalty } = augmentText(words, closer, x - 11, y + 42, lost);
  if (!effect) return;
  return ability.name + " · " + effect + (penalty ? " / " + penalty : "");
}
export function panel(
  scan: Scan,
  names: Names,
  hero = "",
): Reading | undefined {
  const words = mapBoxes(scan, scan.words),
    cleaned = mapBoxes(scan, scan.prices ?? []),
    titles = mapBoxes(scan, scan.titles ?? []),
    cardPrices = mapBoxes(scan, scan.cardPrices ?? []),
    cardWords = mapBoxes(scan, scan.cardWords ?? []);
  const centers = [473, 644, 815];
  const totals = centers.filter((x) =>
    row(words, x - 24, 147, 18, 7).some((b) => /^total/.test(key(b.text))),
  );
  const heading = row(words, 987, 169, 75, 6)
    .map((w) => key(w.text))
    .join("");
  // A tooltip can cover two of the three totals, or the whole right column.
  // The fixed headings then still show that this is the shop. Covered cards
  // are reported below instead of guessed.
  const augments = row(words, 983, 74, 50, 6).some((w) =>
    /augments/.test(key(w.text)),
  );
  const lives = row(words, 984, 420, 30, 9).some(
    (w) => key(w.text) === "lives",
  );
  // An augment with a penalty is taller and pushes this heading down.
  const limited = row(words, 963, 178, 14, 14).some(
    (w) => key(w.text) === "limited",
  );
  const known =
    augments || heading.includes("limitedtime") || (limited && lives);
  const needed = augments && lives ? 1 : known ? 2 : lives ? 3 : Infinity;
  if (totals.length < needed) {
    // While the board slides in, its cards sit beside their final place.
    const moving = centers.filter((x) =>
      row(words, x - 24, 147, 24, 26).some(
        (b) => /^total/.test(key(b.text)) && Math.abs(b.y - 147) >= 4,
      ),
    );
    return moving.length > 1
      ? { round: "unknown", offers: [], warnings: [], reliable: false }
      : undefined;
  }
  const offers: OfferRead[] = [],
    warnings = new Set<string>();
  const mainTitles = new Map<number, string>();
  const other: string[] = [];
  const unread: string[] = [];
  const half = new Set<string>();
  const hidden: NonNullable<Reading["hidden"]> = [];
  // Where a scan coordinate lies on the reference grid, and back.
  const screenX = (x: number) =>
    ((x - 730) * scan.height) / 611 + scan.width / 2;
  // A limited offer can also be a card in a column, at another price. That is
  // a real shop, so keep the cheaper one. A price that is only the tail of the
  // other, such as 400 and 1,400, is a misread and still needs a check.
  const repeated = (prev: OfferRead, amount: number) => {
    const [low, high] = [prev.price!, amount].sort((a, b) => a - b);
    if (String(high).endsWith(String(low)))
      warnings.add("Check repeated offers at different prices.");
    else {
      prev.price = low;
      twice.push(
        prev.name +
          ": shown at " +
          low.toLocaleString("en-US") +
          " and " +
          high.toLocaleString("en-US") +
          ". The lower price is used.",
      );
    }
  };
  const twice: string[] = [];
  const send = (
    e: Card | undefined,
    x: number,
    y: number,
    p: Box | undefined,
    main = false,
    effect?: string,
    pin?: Pick<OfferRead, "parent" | "pinnable">,
  ) => {
    const amount = p && quoted(p.text);
    if (!e || !p || !amount) {
      if (main)
        hidden.push({ x: screenX(x), ...(amount ? { total: amount } : {}) });
      return;
    }
    const id = [e.collection, e.kind, e.key].join("/");
    const prev = offers.find((o) => o.id === id);
    if (prev) {
      if (prev.price !== amount) repeated(prev, amount);
      return;
    }
    offers.push({
      id,
      name: e.name,
      ...(effect ? { effect } : {}),
      ...pin,
      price: amount,
      confidence: 1,
      x: screenX(x),
      y: (y * scan.height) / 611,
    });
  };
  const price = (
    x: number,
    y: number,
    dx: number,
    dy: number = 5,
    component = false,
    strict = false,
  ) => {
    const candidates = (a: Box[]) => {
      const parts = row(a, x, y, dx, dy);
      const out: Box[] = [];
      for (let j = 0; j < parts.length; j++) {
        const w = parts[j],
          left = parts[j - 1];
        if (
          left &&
          /^[1-9]$/.test(left.text) &&
          /^[,.]\d{3}$/.test(w.text) &&
          w.x - w.w / 2 - left.x - left.w / 2 < 3
        ) {
          out.push({ ...w, text: left.text + w.text });
        } else if (
          component &&
          w.h >= 6 &&
          /^\d{2,4}\*$/.test(w.text) &&
          !(left && /[,.]$/.test(left.text))
        ) {
          // The gold icon sometimes joins the large price as a trailing
          // asterisk. Restrict this to the anchored component-price row.
          out.push({ ...w, text: w.text.slice(0, -1) });
        } else if (quoted(w.text) != null && !(left && /[,.]$/.test(left.text)))
          out.push(w);
      }
      return out;
    };
    const a = candidates(cleaned),
      b = candidates(words);
    if (strict && new Set([...a, ...b].map((w) => quoted(w.text))).size > 1)
      return;
    const first = a.at(-1),
      second = b.at(-1);
    // The cleaned read can lose the leading "2," of "2,106". When it is only
    // the tail of the plain read, the longer price is the whole one.
    if (
      first &&
      second &&
      /^[1-9]\d?[,.]\d{3}$/.test(second.text) &&
      /^\d{3}$/.test(first.text) &&
      second.text.endsWith(first.text)
    )
      return second;
    return first ?? second;
  };
  for (const x of centers) {
    const name = (b: Box[]) =>
      label(
        row(b, x, 75, 79, 7).filter((w) => w.h >= 4.5),
        names,
        ["item"],
      );
    const rest = (b: Box[]) =>
      partOfTitle(
        row(b, x, 75, 79, 7).filter((w) => w.h >= 4.5),
        names,
      );
    const item = name(titles) ?? name(words) ?? rest(titles) ?? rest(words);
    if (item) mainTitles.set(x, item.name);
    const quote = price(x + 10, 147, 22, 6);
    const solo =
      item &&
      !quote &&
      row(words, x, 171, 75, 6).length > 0 &&
      label(row(words, x, 171, 75, 6), names, ["item"])?.key === item.key;
    send(item, x, 75, solo ? price(x - 12, 184, 28, 5) : quote, true);
  }
  // The paid augment is isolated at the top of the right column. Ability
  // names printed inside a component describe a bonus, not another offer.
  const headingWords = row(words, 986, 96, 74, 5);
  const named = abilityName(headingWords, names, ["ability", "souvenir"]);
  const aug = named?.kind === "ability" ? named : undefined;
  const relic = named?.kind === "souvenir" ? named : undefined;
  const special = label(headingWords, names, ["upgrade"]);
  const generic = genericRolls.get(
    key(headingWords.map((b) => b.text).join("")),
  );
  // A card with a penalty moves the actual price down one row, and a third or
  // fourth effect line by half a row each.
  const badge = row(words, 985, 142, 10, 14).find((b) =>
    rarity.test(key(b.text)),
  );
  const extra = badge ? Math.max(0, badge.y - 132) : 0;
  const augPrice =
    (extra > 4
      ? (price(982, 164 + extra, 30, 5, false, !!special) ??
        price(982, 148 + extra, 30, 5, false, !!special))
      : undefined) ??
    price(982, 164, 30, 5, false, !!special) ??
    price(982, 148, 30, 5, false, !!special);
  if (augPrice) {
    let card: Card | undefined = aug ?? special;
    if (relic && !aug && (!relic.pool?.length || relic.pool.includes(hero))) {
      card = {
        collection: "midway",
        kind: "upgrade",
        key: "relic_" + relic.key,
        name: relic.name + " augment",
      };
    } else if (generic) {
      card = { collection: "midway", kind: "upgrade", ...generic };
    }
    if (card) {
      const lower = augPrice.y - extra > 157;
      const read = augmentText(words, cardWords, 974, 110, () =>
        half.add(card.name),
      );
      const penalty = lower ? read.penalty : "";
      const effect = [read.effect, penalty].filter(Boolean).join(" / ");
      if (isSpecialOffer(card)) {
        // A lower price row means there is a second line. Do not call
        // a partly obscured amplifier a verified positive roll.
        send(
          card,
          986,
          96,
          augPrice,
          false,
          lower && !penalty ? undefined : effect,
          { pinnable: false },
        );
      } else send(card, 986, 96, augPrice, false, effect);
    } else {
      other.push(
        (relic?.name ?? "Special") + " augment · " + quoted(augPrice.text),
      );
    }
  }
  const life = names.get("lives")?.[0];
  const maxLives = /^atma[xy]/.test(
    row(words, 984, 471, 60, 6)
      .map((w) => key(w.text))
      .join(""),
  );
  if (!maxLives)
    send(life, 986, 412, price(985, 471, 28), false, undefined, {
      pinnable: false,
    });
  // Limited offers have two separate text rows. The discounted total is
  // right of the downward arrow. Never take the smaller grey list price.
  const promo = words.filter(
    (w) => w.x > 952 && w.x < 1059 && w.y > 186 && w.y < 385 && w.h > 4.9,
  );
  const seen = new Set<Box>();
  for (const w of promo) {
    if (seen.has(w)) continue;
    const line = row(promo, 1004, w.y, 56, 3.5);
    line.forEach((b) => seen.add(b));
    const e = label(line, names, ["item", "souvenir", "upgrade"]);
    const p = price(995, w.y + 26, 15, 5, false, e && isSpecialOffer(e));
    if (!e) {
      const name = key(line.map((b) => b.text).join(""));
      if (p && name === "bunkdagger")
        other.push("Check Blink Dagger · " + quoted(p.text));
      continue;
    }
    if (isSpecialOffer(e) && !p) {
      other.push(e.name + " · check price");
      continue;
    }
    send(e, 986, w.y, p, false, undefined, { pinnable: false });
  }
  for (const x of centers) {
    const column = words.filter(
      (w) =>
        w.x > x - 32 &&
        w.x < x + 73 &&
        w.y > 164 &&
        w.y < 455 &&
        w.h >= 4.9 &&
        w.h < 9,
    );
    for (const w of column) {
      if (seen.has(w)) continue;
      const line = row(column, x + 20, w.y, 54, 3.4);
      line.forEach((b) => seen.add(b));
      const left = line[0].x - line[0].w / 2;
      if (Math.abs(left - (x - 30)) > 4) continue;
      const e = label(line, names, ["item"]);
      if (!e) continue;
      const plain = price(x - 7, w.y + 10.8, 27, 3.6, true);
      const closer = closerPrice(cardPrices, words, x, w.y);
      const p = closer.box ?? (plain && plain.h >= 5.5 ? plain : undefined);
      if (!p) {
        // An owned part shows no price. Anything else is a card for sale.
        if (closer.shown) unread.push(e.name + ": couldn’t read the price.");
        continue;
      }
      // A component shares the pin directly beneath its column title.
      // Never suggest pinning the component itself if that title is hidden.
      const parent = mainTitles.get(x);
      const effect = componentEffect(words, names, x, w.y, cardWords, () =>
        half.add(e.name),
      );
      // The price says that an augment is attached even if its text is hidden.
      if (!effect && pricedAugment(e.key, quoted(p.text))) half.add(e.name);
      send(
        e,
        x,
        w.y,
        p,
        false,
        effect,
        parent ? { parent } : { pinnable: false },
      );
    }
  }
  if (hidden.length)
    warnings.add(
      "Check the main item names and totals hidden or unreadable on screen.",
    );
  // A bonus without its number makes a good card look weak. Say which one.
  const partial = offers
    .filter((o) => half.has(o.name))
    .map((o) => o.name + ": couldn’t read all of its bonus.");
  other.push(...deferExtraTools(offers));
  if (offers.length > scanCapacity(offers))
    warnings.add("Too many offers. Check the shop manually.");
  return {
    round: "shop",
    offers: offers.slice(0, scanCapacity(offers)),
    reliable: !warnings.size && offers.length > 0,
    warnings: [...warnings],
    layout: "panel",
    maxLives,
    other,
    ...(hidden.length ? { hidden } : {}),
    ...(unread.length || partial.length || twice.length
      ? { unread: [...new Set([...unread, ...partial, ...twice])] }
      : {}),
  };
}
