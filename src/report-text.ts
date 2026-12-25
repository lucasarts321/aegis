import type { Build } from "./community.ts";
import type { Entry } from "./reference";
import { isInventoryOnly } from "./strategy.ts";

// User-supplied, visible text only. Never follow a link or retain the paste.
// Missing fields are absent so the review form can preserve its existing values.
const MAX_CHARS = 120_000;
const key = (s: string) =>
  s.replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
const unique = <T>(values: Set<T>) =>
  values.size === 1 ? [...values][0] : undefined;

function damage(value: string) {
  const n =
    /^(0|[1-9]\d{0,9}|[1-9]\d{0,2}(?:,\d{3}){1,3})(?:\s*\(\d{1,3}(?:\.\d+)?%\))?$/.exec(
      value,
    );
  if (!n) return;
  const number = Number(n[1].replaceAll(",", ""));
  if (number <= 9_999_999_999) return number;
}

function seconds(value: string) {
  const clock = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(value);
  const units = /^(?:(\d{1,2})h\s*)?(\d{1,3})m\s*([0-5]?\d)s$/i.exec(value);
  const time = clock || units;
  if (!time || (time[1] && Number(time[2]) >= 60)) return;
  const n =
    Number(time[1] || 0) * 3600 + Number(time[2]) * 60 + Number(time[3]);
  if (n > 0 && n <= 86400) return n;
}

function difficulty(value: string) {
  const m =
    /^([1-9]\d?)(?:\s*[·–—-]\s*(?:Puppet King|Insanity(?: \d+)?|Harlequin|Jester|Joker|Clown))?$/i.exec(
      value,
    );
  if (m) return Number(m[1]);
}

// The copy can split a total across several elements, or join "Total" and
// the value. Require the source count so an attack row cannot pass as a total.
function breakdownTotal(lines: string[], index: number) {
  if (!/^total(?=[\d\s:]|$)/i.test(lines[index])) return;
  const value = lines.slice(index, index + 4).join(" ");
  const m = /^total\s*:?\s*([\d,]+)\s+\d+\s+sources?\b/i.exec(value);
  if (m) return damage(m[1]);
}

type Section = "items" | "souvenirs" | "breakdown" | "";
const endOfReport =
  /^(?:similar builds|related builds|recommended builds|more builds|other builds|more like this|enter a match id|share to a community|team scoreboard|team overview|player builds|all players)\b/i;
const endOfSection =
  /^(?:hero abilities|abilities|other augments|eldritch|damage sources|match awards|match records|blessings|strange exchange|notes|team|squad|inventory|backpack|stash|skills|build notes|comments)$/i;
const header =
  /^(?:.*?[·•|]\s*)?([^·•|]+?)\s*[·•|]\s*Run Report(?:\s*[·•|].*)?$/i;
const metric =
  /^(final boss (?:damage|dmg)|boss (?:damage|dmg)|(?:total )?(?:damage|dmg)|difficulty|run time|runtime|duration|hero)(?=$|[\s:=\d])\s*[:=]?\s*(.*)$/i;
const listLabel =
  /^(equipment(?:\s*(?:&|and)\s*augments)?|(?:final |core )?items?|gear|(?:first |opening )?souvenirs?(?:\s+augments)?|item base stats on|stats on)(?=$|\s*[:=])\s*[:=]?\s*(.*)$/i;

export function parseReport(text: string, entries: Entry[]): Partial<Build> {
  if (!text || text.length > MAX_CHARS) return {};
  const lines = text
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .split(/[\r\n\u2028\u2029;\t]+/)
    .map((line) =>
      line
        .trim()
        .replace(/^#{1,4}\s+|^[•*]\s*|^-\s+(?=[a-z])/i, "")
        .replace(/\s+/g, " "),
    )
    .filter(Boolean);
  const heroNames = new Map<string, string>();
  const names = {
    items: new Map<string, string>(),
    souvenirs: new Map<string, string>(),
  };
  for (const e of entries) {
    if (e.collection === "midway" && e.kind === "hero")
      heroNames.set(key(e.name), e.name);
    if (e.collection === "midway" && e.kind === "souvenir")
      names.souvenirs.set(key(e.name), e.name);
    if (
      e.kind === "item" &&
      !isInventoryOnly(e) &&
      e.name !== "Extra life" &&
      e.category !== "Recipe"
    )
      names.items.set(key(e.name), e.name);
  }
  const heroes = new Set<string>();
  const identify = (value: string) => {
    const hero = heroNames.get(key(value));
    if (hero) heroes.add(hero);
  };
  const fields = {
    damage: new Set<number>(),
    boss: new Set<number>(),
    finalBoss: new Set<number>(),
    seconds: new Set<number>(),
    difficulty: new Set<number>(),
  };
  const chosen = { items: new Set<string>(), souvenirs: new Set<string>() };
  const statsOn = new Set<string>();
  const breakdown: number[] = [];
  let section: Section = "",
    host = "",
    finalHeading = false,
    sawTitle = false,
    started = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      next = lines[i + 1] ?? "";
    if (started && endOfReport.test(line)) break;
    const title = header.exec(line);
    if (title) {
      if (sawTitle || fields.damage.size || chosen.items.size) break;
      identify(title[1]);
      section = "";
      host = "";
      sawTitle = true;
      started = true;
      continue;
    }
    // A pasted page may include all four portraits. Only use the selected
    // hero heading, never the other names in the lineup.
    const guide = /^View (.+?) Hero Guide(?:\s*→)?$/i.exec(line);
    if (guide) identify(guide[1]);
    if (/^(?:run time|runtime)$/i.test(next)) identify(line);
    if (/^damage breakdown$/i.test(line)) {
      section = "breakdown";
      host = "";
      started = true;
      continue;
    }
    const group = listLabel.exec(line);
    if (/^augments$/i.test(line) || endOfSection.test(line) || group) {
      section = "";
      host = "";
    }
    if (section === "breakdown") {
      if (/^(?:total damage\s*[|·•]?\s*)?(?:Cogliacci|final boss)$/i.test(line))
        finalHeading = true;
      const n = breakdownTotal(lines, i);
      if (n !== undefined) breakdown.push(n);
      continue;
    }
    const label = metric.exec(line);
    if (label) {
      const field = key(label[1]),
        value = label[2] || next;
      if (field === "hero") identify(value);
      else {
        const name =
          field === "difficulty"
            ? "difficulty"
            : /time|duration/.test(field)
              ? "seconds"
              : field.startsWith("final")
                ? "finalBoss"
                : field.startsWith("boss")
                  ? "boss"
                  : "damage";
        const n =
          name === "seconds"
            ? seconds(value)
            : name === "difficulty"
              ? difficulty(value)
              : damage(value);
        if (n !== undefined) fields[name].add(n);
      }
      started = true;
      continue;
    }
    if (group) {
      const kind = key(group[1]);
      if (kind.endsWith("stats on")) {
        for (const candidate of (group[2] || next).split(/[,|·•+]/)) {
          const item = names.items.get(key(candidate));
          if (item) statsOn.add(item);
        }
        continue;
      }
      section = kind.includes("souvenir") ? "souvenirs" : "items";
      if (!group[2]) continue;
    }
    if (!section) continue;
    const selection = section;
    const content = group?.[2] || line;
    if (
      section === "items" &&
      /^item base stats(?:\b|stats and passive)/i.test(content)
    ) {
      if (host) statsOn.add(host);
      continue;
    }
    const pieces = content.split(/[,|·•+]/);
    const matches = pieces
      .map((s) => names[selection].get(key(s)))
      .filter((n): n is string => !!n);
    if (matches.length) {
      started = true;
      matches.forEach((n) => chosen[selection].add(n));
      host = section === "items" && pieces.length === 1 ? matches[0] : "";
    } else if (!/[+%×]| — |^\d+ augments?$/i.test(content)) {
      host = "";
    }
  }
  // Only attach an unlabeled final-boss total if the site's two-source
  // breakdown was copied intact, including the selected boss and matching
  // overall total. Never substitute the general boss number.
  if (
    finalHeading &&
    breakdown.length === 2 &&
    breakdown[0] === unique(fields.damage) &&
    breakdown[1] <= (unique(fields.boss) ?? breakdown[0])
  )
    fields.finalBoss.add(breakdown[1]);
  if (heroes.size > 1) return {};
  const result: Partial<Build> = {};
  if (heroes.size === 1) result.hero = unique(heroes);
  for (const name of Object.keys(fields) as (keyof typeof fields)[]) {
    const value = unique(fields[name]);
    if (value !== undefined) result[name] = value;
  }
  if (chosen.items.size && chosen.items.size <= 9)
    result.items = [...chosen.items];
  if (chosen.souvenirs.size && chosen.souvenirs.size <= 12)
    result.souvenirs = [...chosen.souvenirs];
  const hosts = [...statsOn].filter((n) => result.items?.includes(n));
  if (hosts.length) result.statsOn = hosts;
  return result;
}
