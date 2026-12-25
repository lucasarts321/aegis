import type { Entry } from "./reference";

export type Build = {
  url: string;
  title: string;
  hero: string;
  opener?: string;
  difficulty: number | null;
  items: string[];
  souvenirs: string[];
  statsOn: string[];
  damage: number | null;
  boss: number | null;
  finalBoss: number | null;
  seconds: number | null;
  notes: string;
  enabled: boolean;
};

// Two hand-reviewed public results, with no player IDs.
// The final souvenir set alone cannot tell us the order of purchases.
export const examples: Build[] = [
  {
    url: "https://midwaymadness.org/en/publications/c1a261e1a135d212aedeac1359c3fa4e/",
    title: "Seed Repeater + Daedalus",
    hero: "Hoodwink",
    difficulty: 5,
    items: [
      "Vambrace",
      "Power Treads",
      "Mjollnir",
      "Butterfly",
      "Daedalus",
      "Ballista",
    ],
    souvenirs: ["Seed Repeater"],
    statsOn: ["Daedalus"],
    damage: 1638455,
    boss: 255113,
    finalBoss: 212291,
    seconds: 2475,
    notes:
      "Five Seed Repeater chance upgrades (+54%). Two Item Base Stats augments on Daedalus.",
    enabled: true,
  },
  {
    url: "https://midwaymadness.org/en/publications/52b92684699928d9b1a3319180eb861b/",
    title: "Right Click Hoodwink",
    hero: "Hoodwink",
    difficulty: 5,
    items: [
      "Ballista",
      "Mjollnir",
      "Power Treads",
      "Wind Waker",
      "Daedalus",
      "Hydra's Breath",
    ],
    souvenirs: ["Seed Repeater"],
    statsOn: ["Daedalus"],
    damage: 2127837,
    boss: 225256,
    finalBoss: 186551,
    seconds: 3074,
    notes:
      "Two Seed Repeater chance upgrades (+21%). Two Item Base Stats augments on Daedalus.",
    enabled: true,
  },
];

export function openDotaId(url: string): string | undefined {
  const u = new URL(url);
  if (!/^(?:www\.)?(?:opendota|dotabuff)\.com$/.test(u.hostname)) return;
  return u.pathname.match(/^\/matches\/([1-9]\d{5,14})(?:\/|$)/)?.[1];
}

export function normalizeLink(raw: string): string {
  const txt = raw.trim();
  const invalid = () =>
    new Error(
      "Paste a public HTTPS link without credentials or a custom port.",
    );
  if (
    txt.length > 2048 ||
    !/^https:\/\/[^/]/i.test(txt) ||
    /[\s\\\x00-\x1F<>"]/.test(txt)
  )
    throw invalid();
  let u: URL;
  try {
    u = new URL(txt);
  } catch {
    throw invalid();
  }
  const hostname = u.hostname;
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i.test(hostname) ||
    /\.(?:localhost|local|lan|internal|home|onion)$/.test(hostname)
  )
    throw invalid();
  if (/^(?:www\.)?midwaymadness\.org$/.test(hostname)) {
    const pub = u.pathname.match(
      /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?publications\/([a-f0-9]{32})\/?$/i,
    );
    if (pub)
      return (
        "https://midwaymadness.org/en/publications/" +
        pub[1].toLowerCase() +
        "/"
      );
  }
  const match = openDotaId(u.href);
  if (match)
    return (
      "https://www." + u.hostname.replace(/^www\./, "") + "/matches/" + match
    );
  for (const k of [...u.searchParams.keys()])
    if (/^(utm_|gclid$|fbclid$|msclkid$)/i.test(k)) u.searchParams.delete(k);
  if (u.href.length > 2048) throw invalid();
  return u.href;
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function guideSlug(u: URL) {
  const host = u.hostname.replace(/^www\./, "");
  if (host === "midwaystats.com")
    return u.pathname.match(/^\/hero\/([^/]+)\/?$/i)?.[1];
  if (host === "statsdota.com")
    return u.pathname.match(
      /^\/(?:[a-z]{2}\/)?events\/balagan-bezumiya\/([^/]+)\/?$/i,
    )?.[1];
}
export function isGuide(url: string) {
  const u = new URL(url);
  return !!guideSlug(u) || /^(www\.)?midwaystats\.com$/.test(u.hostname);
}

export function newBuild(url: string, entries: Entry[] = []): Build {
  url = normalizeLink(url);
  const known = examples.find((b) => b.url === url);
  if (known) return structuredClone(known);
  const u = new URL(url);
  const hint = slug(guideSlug(u) ?? "");
  const hero =
    entries.find(
      (e) =>
        e.collection === "midway" && e.kind === "hero" && slug(e.name) === hint,
    )?.name ?? "";
  return {
    url,
    title: hero ? hero + " guide · " + u.hostname : "",
    hero,
    difficulty: null,
    items: [],
    souvenirs: [],
    statsOn: [],
    damage: null,
    boss: null,
    finalBoss: null,
    seconds: null,
    notes: "",
    enabled: false,
  };
}
export const isComplete = (b: Build): boolean =>
  !!b.hero &&
  Number.isInteger(b.difficulty) &&
  b.difficulty! >= 1 &&
  b.difficulty! <= 99 &&
  b.items.length > 0 &&
  b.souvenirs.length > 0 &&
  !isGuide(b.url);
export function validateBuild(b: Build, entries: Entry[]): Build {
  function number(n: number | null, name: string, min = 0, max = 9999999999) {
    if (n !== null && (!Number.isSafeInteger(n) || n < min || n > max))
      throw Error(
        name + " must be a whole number from " + min + " to " + max + ".",
      );
    return n;
  }
  function line(s: string, n: number, label: string) {
    if (typeof s !== "string" || s.trim().length > n)
      throw Error(label + " must be at most " + n + " characters.");
    return s.trim();
  }
  const valid = (kind: string, name: string) =>
    entries.some(
      (e) =>
        e.kind === kind &&
        e.name === name &&
        (kind !== "hero" || e.collection === "midway"),
    );
  if (b.hero !== "" && !valid("hero", b.hero))
    throw Error("Choose a Midway hero.");
  const list = (v: string[], kind: string, limit: number) => {
    if (
      !Array.isArray(v) ||
      v.length > limit ||
      new Set(v).size !== v.length ||
      !v.every((n) => valid(kind, n))
    )
      throw Error(
        "Check the " + kind + " selection for duplicates or unknown names.",
      );
    return [...v];
  };
  const row: Build = {
    url: normalizeLink(b.url),
    title: line(b.title, 100, "Title"),
    notes: line(b.notes, 600, "Notes"),
    hero: b.hero,
    ...(typeof b.opener === "string" && b.souvenirs.includes(b.opener)
      ? { opener: b.opener }
      : {}),
    difficulty: number(b.difficulty, "Difficulty", 1, 99),
    seconds: number(b.seconds, "Run time", 1, 86400),
    damage: number(b.damage, "Damage"),
    boss: number(b.boss, "Boss damage"),
    finalBoss: number(b.finalBoss, "Final boss damage"),
    items: list(b.items, "item", 9),
    souvenirs: list(b.souvenirs, "souvenir", 12),
    statsOn: list(b.statsOn, "item", 9),
    enabled: false,
  };
  if (row.statsOn.some((n) => !row.items.includes(n)))
    throw Error("Select an equipped item for Item Base Stats.");
  if (
    (row.boss ?? row.finalBoss ?? 0) > (row.damage ?? Infinity) ||
    (row.finalBoss ?? 0) > (row.boss ?? Infinity)
  )
    throw Error(
      "Check the totals. Final boss damage is part of boss damage, which is part of total damage.",
    );
  row.enabled = b.enabled === true && isComplete(row);
  return row;
}

export function validateLibrary(value: unknown, entries: Entry[]) {
  if (!Array.isArray(value)) throw Error("Invalid local build library.");
  const rows = value.map((b) => validateBuild(b, entries));
  if (new Set(rows.map((b) => b.url)).size !== rows.length)
    throw Error("This link is already saved.");
  return rows;
}
