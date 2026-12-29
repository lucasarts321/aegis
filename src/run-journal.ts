import { finalPlayer, type Frame } from "./live.ts";
import type { Entry } from "./reference";
import type { Board } from "./run-review";

export type JournalRun = {
  id?: string;
  matchId?: string;
  hero: string;
  outcome: string;
  source: string;
  damage: string;
  boss: string;
  kills: string;
  deaths: string;
  taken: string;
  notes: string;
  /** When the match ended, or was last seen. */
  at?: number;
  /** Hero level at the end, from Dota’s feed. */
  level?: number;
  /** Dota’s feed session, to match what was read during play. */
  session?: number;
  /** The rest are reference IDs. */
  souvenirs?: string[];
  opener?: string;
  gear?: string[];
  augments?: Record<string, string[]>;
  /** What was advised and bought in each shop. */
  shops?: Board[];
};
export type Ending = {
  matchId: string;
  session: number;
  start: number;
  end: number;
  data: Frame;
};

function integer(value: unknown, max: number) {
  const n =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max
    ? n
    : undefined;
}
export function completedRuns(rows: Ending[], entries: Entry[]): JournalRun[] {
  const seen = new Set<string>();
  const results: JournalRun[] = [];
  for (const row of rows) {
    if (
      !row?.data?.map ||
      !/^[1-9]\d*$/.test(row.matchId) ||
      seen.has(row.matchId)
    )
      continue;
    const frame = row.data;
    const player = finalPlayer(frame, entries);
    if (!player?.hero || player.match !== row.matchId) continue;
    // In the four-player Midway mode the party occupies the Radiant slots.
    // Never derive a result from elapsed time, deaths or a disappearance.
    const winner = frame.map?.win_team?.toLowerCase();
    const outcome =
      winner === "radiant"
        ? "Win"
        : winner === "dire"
          ? "Loss"
          : "Result unknown";
    const seconds = integer(frame.map?.clock_time, 86400);
    const level = integer(frame.hero?.level, 100);
    const date = new Date(row.start);
    const source = [
      Number.isFinite(date.getTime())
        ? date.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })
        : "",
      seconds == null
        ? ""
        : Math.floor(seconds / 60) +
          "m " +
          String(seconds % 60).padStart(2, "0") +
          "s",
    ]
      .filter(Boolean)
      .join(" · ");
    const gear = player.gear ?? player.partialGear ?? [];
    const notes = [
      level == null ? "" : "Level " + level + ".",
      player.gold == null
        ? ""
        : player.gold.toLocaleString("en-US") + " gold left.",
    ]
      .filter(Boolean)
      .join(" ");
    // Event kills and damage differ from regular hero kills, last hits and
    // hero damage. Only the Midway scoreboard can fill these fields.
    results.push({
      hero: player.hero,
      source,
      id: "midway-" + row.matchId,
      matchId: row.matchId,
      outcome,
      damage: "",
      boss: "",
      kills: "",
      taken: "",
      deaths: String(integer(frame.player?.deaths, 99999) ?? ""),
      level,
      notes,
      at: row.end,
      session: row.session,
      gear,
      souvenirs: player.souvenirs,
    });
    seen.add(row.matchId);
  }
  return results;
}

// Keep automatically captured rows in SQLite until deliberately edited.
// A reviewed scorecard can have an older, date-based ID in WebView storage.
export function combineJournal(
  saved: JournalRun[],
  reviewed: JournalRun[],
  captured: JournalRun[],
  removed: Set<string>,
) {
  const aliases = new Map<string, string>();
  for (const r of reviewed) if (r.id && r.matchId) aliases.set(r.id, r.matchId);
  const seen = new Set<string>();
  const matches = new Set<string>();
  for (const id of removed) {
    seen.add(id);
    const match = aliases.get(id) ?? id.match(/^midway-(\d+)$/)?.[1];
    if (match) matches.add(match);
  }
  function unique(row: JournalRun) {
    const id = row.id;
    if (!id) return row;
    const match = row.matchId ?? aliases.get(id);
    if (seen.has(id) || (match && matches.has(match))) return;
    seen.add(id);
    if (match) matches.add(match);
    return match && !row.matchId ? { ...row, matchId: match } : row;
  }
  const collect = (list: JournalRun[]) =>
    list.map(unique).filter((r): r is JournalRun => !!r);
  // Never delete or fold existing user records during automatic import.
  const existing = saved.map((row) => {
    if (!row.id) return row;
    const match = row.matchId ?? aliases.get(row.id);
    seen.add(row.id);
    if (match) matches.add(match);
    return match && !row.matchId ? { ...row, matchId: match } : row;
  });
  const incoming = collect(reviewed),
    automatic = collect(captured);
  return {
    saved: [...incoming, ...existing],
    automatic,
    changed:
      !!incoming.length ||
      existing.length !== saved.length ||
      existing.some((r, i) => saved[i] !== r),
  };
}
