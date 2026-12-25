import type { Entry } from "./reference";
import type { Scan, Word } from "./vision";
import rolls from "../scripts/puppet-labels.json" with { type: "json" };

// All geometry is relative to a centered 1440-high HUD. The card column
// appears on the right of an equipped item tooltip, above the inventory.
export type SocketText = {
  slot: number;
  index: number;
  host?: string;
  effect: string;
  tier: string;
  curse: "attached" | "full" | "none" | "unknown";
  complete: boolean;
};
export type SocketPanel = {
  host: string;
  occupied: number;
  empty: number;
  complete: boolean;
  cards: SocketText[];
};

type Layers = Word[][];
const cx = (w: Word) => w.x + w.w / 2;
const near = (x: number, y: number, d = 6) => Math.abs(x - y) <= d;
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const title = (s: string) => s[0].toUpperCase() + s.slice(1).toLowerCase();
const tiers =
  /^(?:common|uncommon|rare|legendary|ancient|divine|immortal|eldritch)$/i;
const negative =
  /^(?:maxhealth|health|mana|maxmana|strength|agility|intelligence|intellect|allstats|damage|attackdamage|attackspeed|movespeed|movementspeed|spellamp|spellamplification)$/;
function layers(scan: Scan): Layers {
  const scale = 1440 / scan.height;
  const normal = (a: Word[]) =>
    a
      .filter((w) => w.h * scale >= 7 && w.h * scale < 32 && w.text.trim())
      .map((w) => ({
        text: w.text.trim(),
        x: (w.x - scan.width / 2) * scale + 1720,
        y: w.y * scale,
        w: w.w * scale,
        h: w.h * scale,
      }))
      .sort((a, b) => a.x - b.x);
  return [
    normal(scan.words),
    normal(scan.socketWords ?? []),
    normal(scan.componentWords ?? []),
  ];
}
function line(words: Word[], left: number, right: number, y: number, tol = 5) {
  return words
    .filter((w) => w.x >= left && w.x <= right && near(w.y, y, tol))
    .map((w) => w.text)
    .join(" ")
    .trim();
}
export function names(entries: Entry[], hero: string) {
  const result = new Map<string, string>();
  for (const e of entries) {
    if (
      e.collection === "midway" &&
      ((e.kind === "ability" && e.hero === hero) ||
        (e.kind === "souvenir" && (!e.pool?.length || e.pool.includes(hero))))
    )
      result.set(key(e.name), e.name);
  }
  for (const name of [
    "Augment Amplifier",
    "Item Base Stats",
    "+1 Item Charge",
    "Item Extra Charge",
    "Item Active Bonus",
  ])
    result.set(key(name), name);
  return result;
}
function exact(candidates: string[], catalog: Map<string, string>) {
  const hits = new Set(
    candidates.map((s) => catalog.get(key(s))).filter(Boolean),
  );
  if (hits.size === 1) return [...hits][0];
}
type Field = { text: string; stat: string; sign: string; value: string };
function field(s: string): Field | undefined {
  if (/[+\-−–]\s*[+\-−–]/.test(s)) return;
  const m = s
    .replace(/[−–]/g, "-")
    .replace(/^[_•-](?=[a-z])/i, "")
    .match(
      /^([a-z][a-z0-9' ()./-]*?)\s*:?\s*([+-])\s*(\d+(?:[.]\d+)?)\s*(%?)$/i,
    );
  if (!m || !(+m[3] > 0 && +m[3] < 10000)) return;
  const stat = key(m[1]),
    value = m[3] + m[4];
  return { text: title(m[1]) + " " + m[2] + value, stat, sign: m[2], value };
}
function downside(v: Field) {
  return v.sign === "-"
    ? negative.test(v.stat)
    : /^(itemcost|itemgoldcost)$/.test(v.stat);
}
// Prefer a complete reading over a clipped line. Contradictory signed
// values on native and contrast passes cannot authorize a tool.
function resolve(lines: string[]) {
  const signed = lines
    .map(field)
    .filter((v) => !!v)
    .sort((a, b) => b.stat.length - a.stat.length);
  if (!signed.length) return;
  // A clipped crop may still contain a readable number by itself. It
  // cannot establish a field, but a contradictory number vetoes the line.
  const naked = lines
    .map((s) => s.replace(/[−–]/g, "-").replace(/\s|%/g, ""))
    .filter((s) => /^[+-]\d+(?:\.\d+)?$/.test(s));
  const longest = signed[0].stat;
  // An independently readable first character sometimes falls outside
  // the native recognition box at a tooltip edge. No fuzzy digit repair.
  if (
    signed.some(
      (v) =>
        v.stat !== longest &&
        !(longest.length >= 8 && longest.slice(1) === v.stat),
    ) ||
    new Set(signed.map((v) => v.sign + v.value.replace("%", ""))).size !== 1 ||
    naked.some((n) => n !== signed[0].sign + signed[0].value.replace("%", ""))
  )
    return;
  return (
    signed.find((v) => v.stat === longest && v.value.endsWith("%")) ?? signed[0]
  );
}
// Windows OCR can omit a percent glyph at the edge of an icon. Require
// the same visible subject, rarity, fields, signs and digits before using
// the verified unit. Never supply a missing number from the catalog.
const templates = new Map<string, string[]>();
for (const [id, levels] of Object.entries(rolls.levels)) {
  const subject = (rolls.labels as Record<string, string>)[id]?.split(" · ")[0];
  if (!subject) continue;
  levels.forEach((value, i) => {
    if (!value) return;
    const signature =
      key(subject) + "/" + ["Common", "Uncommon", "Rare", "Legendary"][i];
    const list = templates.get(signature) ?? [];
    list.push(
      value
        .replace("Affix bonus", "Augment power")
        .replace("Item stat bonus", "Stat and passive bonuses"),
    );
    templates.set(signature, list);
  });
}
function verify(subject: string, tier: string, values: Field[]) {
  const choices = templates.get(key(subject) + "/" + tier);
  if (!choices || !values.length) return;
  const matches = choices.filter((value) => {
    const wanted = value.split(" / ").map(field);
    return (
      wanted.length === values.length &&
      wanted.every((e, i) => {
        const v = values[i];
        return (
          e &&
          e.stat === v.stat &&
          e.sign === v.sign &&
          (e.value === v.value || e.value === v.value + "%")
        );
      })
    );
  });
  if (new Set(matches).size !== 1) return;
  return matches[0].replace(/^Acorn shot /, "Acorn Shot ");
}
function tierAt(data: Layers, x: number, y: number) {
  const found = new Set(
    data
      .flat()
      .filter((w) => near(cx(w), x, 8) && near(w.y, y) && tiers.test(w.text))
      .map((w) => title(w.text)),
  );
  return found.size === 1 ? [...found][0] : undefined;
}
export function parseCard(
  data: Layers,
  catalog: Map<string, string>,
  left: number,
  right: number,
  y: number,
  tier: string,
  space: "next" | "tail" | "attached",
  index: number,
): SocketText {
  // y is the top of the rarity ribbon text. Ordinary titles appear 85px
  // above the ribbon and signed values use one or two lines beneath them.
  const read = (dy: number) =>
    data.map((row) => line(row, left - 5, right, y + dy));
  const basic = { slot: -1, index, tier };
  if (tier === "Eldritch") {
    const penalty = resolve(read(-58));
    const complete = !!penalty && downside(penalty);
    return {
      ...basic,
      curse: "full",
      effect: complete ? "Eldritch · " + penalty.text : "Eldritch",
      complete,
    };
  }
  const name = exact(read(-85), catalog);
  const first = read(-53),
    second = read(-33);
  const wrapped = first.map((s, i) => s + " " + second[i]);
  const one = resolve(first);
  const two = resolve(second);
  const values = one
    ? [one, ...(two ? [two] : [])]
    : [resolve(wrapped)].filter((v) => !!v);
  const extraLine = !!one && !two && second.some((s) => !!s);
  // A separate penalty stripe follows the rarity, whereas a fully
  // Eldritch card has its penalty *above* an Eldritch ribbon.
  const p = resolve(read(34));
  const penalty = space !== "next" && p && downside(p) ? p : undefined;
  const curse = penalty ? "attached" : space === "next" ? "none" : "unknown";
  const verified = name ? verify(name, tier, values) : undefined;
  const effect = [
    verified ?? values.map((v) => v.text).join(" / "),
    penalty?.text,
  ]
    .filter(Boolean)
    .join(" / ");
  return {
    ...basic,
    curse,
    effect: [name, effect].filter(Boolean).join(" · ") || "Unresolved augment",
    complete: !!verified && !extraLine && curse !== "unknown",
  };
}
export function socketPanel(
  scan: Scan,
  entries: Entry[],
  hero: string,
): SocketPanel | undefined {
  if (
    !scan.words.some(
      (w) => /^augments$/i.test(w.text) && w.y > scan.height * 0.15,
    )
  )
    return;
  const data = layers(scan),
    [words] = data;
  const chooseItem = key(line(words, 1610, 1870, 551, 8)) === "chooseanitem";
  const heads = words.filter(
    (w) =>
      /^augments$/i.test(w.text) &&
      w.y > 240 &&
      w.y < 1140 &&
      ([2030, 2118, 2206].some((x) => near(w.x, x, 10)) ||
        // Item selection for an NPC uses wider columns than the inventory.
        (chooseItem && [2208, 2310, 2411].some((x) => near(w.x, x, 10)))),
  );
  if (heads.length !== 1) return;
  const { x, y } = heads[0];
  // Sell price on the left identifies an owned item. On-screen shop cards,
  // ability tooltips and loose augment panels cannot supply this evidence.
  if (
    !words.some(
      (w) =>
        /^sell$/i.test(w.text) &&
        near(w.x, x - 454, 10) &&
        w.y > y &&
        /^sellprice$/.test(key(line(words, x - 464, x - 400, w.y))),
    )
  )
    return;
  const itemTitles = new Map(
    entries.filter((e) => e.kind === "item").map((e) => [key(e.name), e.name]),
  );
  const host = exact(
    [-69, -77].map((offset) => line(words, x - 364, x - 15, y + offset).trim()),
    itemTitles,
  );
  if (!host) return;
  const catalog = names(entries, hero);
  const cards: SocketText[] = [];
  let empty = 0,
    dy = 0,
    complete = true;
  const top = x + 157;
  const hasEmpty = (base: number) =>
    data.some((row) =>
      row.some(
        (w) =>
          /^empty$/i.test(w.text) &&
          near(cx(w), top, 8) &&
          near(w.y, y + base + 59),
      ),
    );
  const ribbon = (base: number) => tierAt(data, top, y + base + 119);
  const another = (base: number) => !!ribbon(base) || hasEmpty(base);
  for (let index = 0; index < 8; index++) {
    const tier = ribbon(dy);
    if (hasEmpty(dy)) {
      if (tier) {
        complete = false;
        break;
      }
      empty++;
      dy += 91;
      continue;
    }
    if (!tier) {
      if (
        data
          .flat()
          .some(
            (w) =>
              near(cx(w), top, 8) &&
              w.y >= y + dy + 39 &&
              (tiers.test(w.text) || /^empty$/i.test(w.text)),
          )
      )
        complete = false;
      break;
    }
    const same = another(dy + 123),
      attached = another(dy + 161);
    if (same && attached) {
      complete = false;
      break;
    }
    const r = parseCard(
      data,
      catalog,
      x + 9,
      x + 233,
      y + dy + 119,
      tier,
      same ? "next" : attached ? "attached" : "tail",
      index,
    );
    cards.push({ ...r, host });
    dy += attached || r.curse === "attached" ? 161 : 123;
  }
  if (!cards.length && !empty) return;
  return { host, occupied: cards.length, empty, complete, cards };
}

// A heading may focus an existing plan on the phone. It cannot establish
// a roll, a host, an available shop offer or the player's choice.
export function toolPrompt(scan: Scan): "cleanse" | "duplicate" | undefined {
  if (
    !scan.words.some((w) => /^choose$/i.test(w.text) && w.y > scan.height * 0.6)
  )
    return;
  const [words] = layers(scan);
  const head = words.find(
    (w) =>
      /^choose$/i.test(w.text) && near(w.y, 937, 30) && near(w.x, 2076, 65),
  );
  if (!head) return;
  const label = key(line(words, head.x - 3, 2500, head.y, 8));
  if (/^chooseaneldritc[hna]augmenttocleanse$/.test(label)) return "cleanse";
  if (label === "chooseanaugmenttoduplicate") return "duplicate";
}

// A pending roll has no host yet. Tool panels point to a socket in a
// three-column grid. A matching header and an unambiguous pointer are
// both necessary before any equipped slot can be returned.
function modal(
  scan: Scan,
  entries: Entry[],
  hero: string,
  pending: boolean,
): SocketText | undefined {
  if (
    !scan.words.some((w) => /^choose$/i.test(w.text) && w.y > scan.height * 0.6)
  )
    return;
  const data = layers(scan),
    [words] = data;
  const head = words.find(
    (w) =>
      /^choose$/i.test(w.text) && near(w.y, 937, 30) && near(w.x, 2076, 65),
  );
  if (!head) return;
  const text = key(line(words, head.x - 3, 2500, head.y, 8));
  if (
    pending
      ? !text.includes("chooseasockettoapplythisaugmentto")
      : !/^choosean(?:eldritc[hna])?augmentto(?:duplicate|upgrade|cleanse|extract)$/.test(
          text,
        )
  )
    return;
  const tierWords = data
    .flat()
    .filter(
      (w) =>
        tiers.test(w.text) &&
        (near(w.y, head.y - 42, 6) ||
          near(w.y, head.y - 80, 6) ||
          (!pending && near(w.y, head.y - 69, 6))) &&
        (pending ? near(cx(w), 2250, 7) : cx(w) > 1730 && cx(w) < 2800),
    );
  const w = tierWords[0];
  if (
    !w ||
    tierWords.some(
      (b) =>
        !near(cx(w), cx(b), 7) ||
        !near(w.y, b.y) ||
        key(w.text) !== key(b.text),
    )
  )
    return;
  const center = cx(w),
    tier = title(w.text),
    attached = head.y - w.y > 55;
  const catalog = names(entries, hero);
  if (pending) {
    return parseCard(
      data,
      catalog,
      center - 156,
      center + 95,
      w.y,
      tier,
      attached ? "attached" : "next",
      -1,
    );
  }
  const col = Math.floor((center - 1700) / 406);
  const index = Math.round((center - 1770 - col * 406) / 44);
  if (
    col < 0 ||
    col > 2 ||
    index < 0 ||
    index > 5 ||
    !near(center, 1770 + col * 406 + index * 44, 9)
  )
    return;
  const card = parseCard(
    data,
    catalog,
    center - 188,
    center + 105,
    w.y,
    tier,
    attached ? "attached" : "next",
    index,
  );
  if (
    text.endsWith("cleanse") &&
    card.curse !== "full" &&
    card.curse !== "attached"
  )
    return;
  return { ...card, slot: col };
}

export function pendingSocket(
  scan: Scan,
  entries: Entry[],
  hero: string,
): SocketText | undefined {
  return modal(scan, entries, hero, true);
}

export function socketText(
  scan: Scan,
  entries: Entry[],
  hero: string,
): SocketText[] {
  const item = socketPanel(scan, entries, hero);
  if (item) return item.cards;
  const tool = modal(scan, entries, hero, false);
  return tool ? [tool] : [];
}
