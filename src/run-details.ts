import type { JournalRun } from "./run-journal";
import type { Board, RunShops } from "./run-review";
import type { Entry } from "./reference";

/** What was seen during one Dota session. Kept from the first moment of a run,
 * so nothing depends on a tidy ending or on Aegis still being open. */
export type RunDetails = {
  session: number;
  match?: string;
  hero: string;
  start: number;
  /** When this last changed. */
  at: number;
  souvenirs: string[];
  opener?: string;
  gear: string[];
  /** Effects read on each item, from its sockets. */
  augments?: Record<string, string[]>;
};
const key = "runDetails";
const limit = 80;
const list = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

export function savedDetails(): RunDetails[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(rows)
      ? rows.filter(
          (r) =>
            r &&
            Number.isFinite(r.session) &&
            Number.isFinite(r.start) &&
            Number.isFinite(r.at) &&
            typeof r.hero === "string" &&
            (r.match === undefined || /^[1-9]\d+$/.test(r.match)) &&
            (r.opener === undefined || typeof r.opener === "string") &&
            (r.augments === undefined ||
              (typeof r.augments === "object" &&
                r.augments &&
                Object.values(r.augments).every(list))) &&
            list(r.souvenirs) &&
            list(r.gear),
        )
      : [];
  } catch {
    return [];
  }
}

type Note = Pick<RunDetails, "session" | "hero"> & Partial<RunDetails>;
/** Adds what is known now. An empty reading never erases an earlier one. */
export function merge(rows: RunDetails[], note: Note, now: number) {
  const old = rows.find(
    (r) => r.session === note.session && r.hero === note.hero,
  );
  const next: RunDetails = {
    session: note.session,
    hero: note.hero,
    match: note.match ?? old?.match,
    start: old?.start ?? now,
    at: now,
    souvenirs: note.souvenirs?.length ? note.souvenirs : (old?.souvenirs ?? []),
    opener: note.opener ?? old?.opener,
    gear: note.gear?.length ? note.gear : (old?.gear ?? []),
    augments: { ...old?.augments, ...note.augments },
  };
  return [next, ...rows.filter((r) => r !== old)]
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}
export function noteDetails(note: Note, now = Date.now()) {
  try {
    localStorage.setItem(key, JSON.stringify(merge(savedDetails(), note, now)));
  } catch {
    // The journal still has the result and items from Dota's feed.
  }
}

const shopKey = "runShops";
// A long run takes about 10 KB. The oldest ones make room.
const shopLimit = 40;
export function savedShops(): RunShops[] {
  try {
    const rows = JSON.parse(localStorage.getItem(shopKey) ?? "[]");
    return Array.isArray(rows)
      ? rows.filter(
          (r) =>
            r &&
            Number.isFinite(r.session) &&
            Number.isFinite(r.at) &&
            typeof r.hero === "string" &&
            Array.isArray(r.boards) &&
            r.boards.every(
              (b: Board) =>
                b &&
                Number.isFinite(b.gold) &&
                Number.isFinite(b.left) &&
                Array.isArray(b.buys),
            ),
        )
      : [];
  } catch {
    return [];
  }
}
export function noteShops(run: RunShops) {
  const rest = savedShops().filter(
    (r) => r.session !== run.session || r.hero !== run.hero,
  );
  // Never let old reviews cost the player anything else that is saved.
  for (const keep of [shopLimit, 10, 1])
    try {
      localStorage.setItem(
        shopKey,
        JSON.stringify([run, ...rest].slice(0, keep)),
      );
      return;
    } catch {
      // Storage is full. Try again with fewer runs.
    }
}
/** The shops of one match in order, also across a reconnect. */
export function shopsFor(rows: RunShops[], run: JournalRun) {
  return rows
    .filter(
      (r) =>
        r.hero === run.hero &&
        (r.match
          ? r.match === run.matchId
          : run.session !== undefined && r.session === run.session),
    )
    .sort((a, b) => a.session - b.session)
    .flatMap((r) => r.boards);
}

/** Everything seen in one match, across a disconnect or a restart of Aegis. */
export function detailsFor(
  rows: RunDetails[],
  match: string,
  session?: number,
) {
  const parts = rows
    .filter(
      (r) =>
        r.match === match ||
        (!r.match && session !== undefined && r.session === session),
    )
    .sort((a, b) => a.start - b.start);
  if (!parts.length) return;
  const last = parts.at(-1)!;
  return {
    ...last,
    start: parts[0].start,
    souvenirs: [...new Set(parts.flatMap((r) => r.souvenirs))],
    opener: parts.find((r) => r.opener)?.opener,
    gear: parts.filter((r) => r.gear.length).at(-1)?.gear ?? [],
    augments: Object.assign({}, ...parts.map((r) => r.augments)) as Record<
      string,
      string[]
    >,
  };
}

/** The last run played before Aegis kept details is still in the saved plan. */
export function adoptLastPlan(prefix: string) {
  try {
    const session = Number(localStorage.getItem(prefix + "liveSession"));
    const plan = JSON.parse(
      localStorage.getItem(prefix + "lastLive") ?? "null",
    );
    if (
      !session ||
      !plan ||
      typeof plan.hero !== "string" ||
      !list(plan.souvenirs) ||
      !list(plan.gear) ||
      !plan.souvenirs.length ||
      savedDetails().some((r) => r.session === session)
    )
      return;
    const opener = plan.context?.opener;
    noteDetails(
      {
        session,
        hero: plan.hero,
        souvenirs: plan.souvenirs,
        gear: plan.gear,
        opener: typeof opener === "string" ? opener : undefined,
      },
      session,
    );
  } catch {
    // An unreadable plan has nothing to offer.
  }
}

/** Fills what a run lacks. Anything already on the run always stays. */
export function withDetails(run: JournalRun, seen?: RunDetails): JournalRun {
  if (!seen || seen.hero !== run.hero) return run;
  const souvenirs = run.souvenirs?.length ? run.souvenirs : seen.souvenirs;
  const gear = run.gear?.length ? run.gear : seen.gear;
  const augments = Object.fromEntries(
    Object.entries(seen.augments ?? {}).filter(
      ([host, effects]) => effects.length && gear.includes(host),
    ),
  );
  const opener = run.opener ?? seen.opener;
  return {
    ...run,
    at: run.at ?? seen.at,
    souvenirs,
    opener: opener && souvenirs.includes(opener) ? opener : undefined,
    gear,
    augments: run.augments ?? augments,
  };
}

/**
 * One journal row with everything known about its match: Dota's own record,
 * what was read during play, then whatever the notes name.
 */
export function enrich(
  run: JournalRun,
  fact: JournalRun | undefined,
  rows: RunDetails[],
  find: (text: string) => Entry[],
): JournalRun {
  let full = { ...run };
  if (fact && fact.hero === run.hero) {
    full.at ??= fact.at;
    full.deaths ||= fact.deaths;
    full.level ??= fact.level;
    if (full.outcome === "Result unknown") full.outcome = fact.outcome;
    if (!full.gear?.length) full.gear = fact.gear;
    if (!full.souvenirs?.length) full.souvenirs = fact.souvenirs;
  }
  if (run.matchId)
    full = withDetails(full, detailsFor(rows, run.matchId, fact?.session));
  // Notes name teammates too, and Axe is also a souvenir.
  const named = find(run.notes).filter(
    (e) => e.kind !== "souvenir" || !e.pool || e.pool.includes(run.hero),
  );
  const ids = (souvenir: boolean) =>
    named
      .filter((e) => (e.kind === "souvenir") === souvenir)
      .map((e) => [e.collection, e.kind, e.key].join("/"));
  if (!full.souvenirs?.length) full.souvenirs = ids(true);
  if (!full.gear?.length) full.gear = ids(false);
  // Every run starts with a souvenir, so a single one was the first.
  if (!full.opener && full.souvenirs.length === 1)
    full.opener = full.souvenirs[0];
  return full;
}

/** Runs whose result never arrived, because Dota or Aegis closed first. */
export function unfinished(
  rows: RunDetails[],
  known: Set<string>,
  playing: string | undefined,
  now: number,
  /** Matches whose scoreboard was already read. */
  over: Set<string> = new Set(),
): JournalRun[] {
  const matches = new Set(rows.flatMap((r) => (r.match ? [r.match] : [])));
  return [...matches].flatMap((match) => {
    if (known.has(match) || match === playing) return [];
    const seen = detailsFor(rows, match)!;
    // Skip a match that was left at once, and one that may still go on.
    if (
      (!seen.souvenirs.length && !seen.gear.length) ||
      seen.at - seen.start < 3 * 60_000 ||
      (now - seen.at < 60_000 && !over.has(match))
    )
      return [];
    return [
      {
        id: "midway-" + match,
        matchId: match,
        hero: seen.hero,
        outcome: "Result unknown",
        source: day(seen.at),
        damage: "",
        boss: "",
        kills: "",
        deaths: "",
        taken: "",
        notes: "",
        at: seen.at,
      },
    ];
  });
}
export const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export type Gap = "result" | "counts" | "souvenirs" | "first" | "items";
/** What a finished run still lacks, most important first. */
export function gaps(run: JournalRun): Gap[] {
  const out: Gap[] = [];
  if (run.outcome === "Result unknown") out.push("result");
  if (![run.damage, run.boss, run.kills, run.taken].every(Boolean))
    out.push("counts");
  if (!run.souvenirs?.length) out.push("souvenirs");
  else if (!run.opener) out.push("first");
  if (!run.gear?.length) out.push("items");
  return out;
}
