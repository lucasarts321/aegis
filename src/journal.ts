import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Entry } from "./reference";
import {
  completedRuns,
  combineJournal,
  type Ending,
  type JournalRun as Run,
} from "./run-journal";
import { withScore, type Score } from "./scoreboard";
import {
  adoptLastPlan,
  enrich,
  savedDetails,
  savedShops,
  shopsFor,
  unfinished,
} from "./run-details";
import { mentionFinder } from "./mentions";

const statKeys = ["damage", "boss", "kills", "deaths", "taken"] as const;

const removedKey = "removedReviewedRunIds";
function storedRuns(): Run[] | null {
  try {
    const rows = JSON.parse(localStorage.getItem("runs") || "null") ?? [];
    return Array.isArray(rows) &&
      rows.every(
        (r) => r && typeof r.hero === "string" && typeof r.notes === "string",
      )
      ? rows
      : null;
  } catch {
    return null; // Never replace an unreadable journal with an empty one.
  }
}
function removedIds() {
  const ids = JSON.parse(localStorage.getItem(removedKey) ?? "[]");
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
    throw Error("Cannot read removed run IDs.");
  return new Set<string>(ids);
}
function reviewed(row: unknown): row is Run & { id: string } {
  if (!row || typeof row !== "object") return false;
  const fields = row as Record<string, unknown>;
  return (
    ["id", "hero", "source", "outcome"].every(
      (k) => typeof fields[k] === "string" && fields[k].trim(),
    ) &&
    (fields.matchId == null ||
      (typeof fields.matchId === "string" &&
        /^[1-9]\d+$/.test(fields.matchId))) &&
    typeof fields.notes === "string" &&
    statKeys.every(
      (k) => typeof fields[k] === "string" && /^\d{0,15}$/.test(fields[k]),
    )
  );
}

/** Heroes won before Aegis kept a journal. Only for the check marks. The coach
 * never reads this, and it never becomes a run. */
const markedKey = "heroesWon";
function savedMarks() {
  try {
    const names = JSON.parse(localStorage.getItem(markedKey) ?? "[]");
    return new Set<string>(
      Array.isArray(names) ? names.filter((n) => typeof n === "string") : [],
    );
  } catch {
    return new Set<string>();
  }
}

export type Row = Run & { key: string };
export type Removal = { ids: string[]; rows: { at: number; run: Run }[] };

const keyOf = (run: Run, index: number) => run.id ?? "saved-" + index;
export function useJournal(
  entries: Entry[],
  scores: Record<string, Score>,
  playing?: string,
) {
  const [journal, update] = useState(storedRuns);
  const [automatic, setAutomatic] = useState<Run[]>([]);
  /** Every finished match Dota reported, also ones edited since. */
  const [facts, setFacts] = useState<Run[]>([]);
  const live = useRef(playing);
  live.current = playing;
  const [warning, warn] = useState("");
  const [refresh, reload] = useState(0);
  const [marked, setMarked] = useState(savedMarks);
  /** Finished matches have been read at least once. */
  const [loaded, setLoaded] = useState(!isTauri());
  function save(all: Run[]) {
    try {
      localStorage.setItem("runs", JSON.stringify(all));
      update(all);
      return true;
    } catch {
      warn("Could not save your journal. Check local storage.");
      return false;
    }
  }
  /** Takes runs out of the journal only. Recordings and Dota’s feed stay. */
  function remove(chosen: Row[]): Removal | undefined {
    const keys = new Set(chosen.map((r) => r.key));
    const rows = (journal ?? []).flatMap((run, at) =>
      keys.has(keyOf(run, at)) ? [{ at, run }] : [],
    );
    try {
      const removed = removedIds();
      const ids = chosen
        .flatMap((r) => [r.id, r.matchId && "midway-" + r.matchId])
        .filter((id): id is string => !!id && !removed.has(id));
      for (const id of ids) removed.add(id);
      localStorage.setItem(removedKey, JSON.stringify([...removed]));
      if (
        !save((journal ?? []).filter((_, i) => !rows.some((r) => r.at === i)))
      )
        return;
      setAutomatic((prev) => prev.filter((r) => !keys.has(r.id!)));
      return { ids: [...new Set(ids)], rows };
    } catch {
      warn("Could not delete these runs. Nothing was changed.");
    }
  }
  function putBack({ ids, rows }: Removal) {
    try {
      const removed = removedIds();
      for (const id of ids) removed.delete(id);
      localStorage.setItem(removedKey, JSON.stringify([...removed]));
      const all = [...(journal ?? [])];
      for (const { at, run } of rows) all.splice(at, 0, run);
      if (!save(all)) return false;
      reload((n) => n + 1);
      return true;
    } catch {
      warn("Could not bring these runs back. Check local storage.");
      return false;
    }
  }
  useEffect(() => {
    let retry: number | undefined;
    function finish() {
      reload((n) => n + 1);
      clearTimeout(retry);
      // The winner can arrive one or more GSI updates after POST_GAME.
      retry = window.setTimeout(() => reload((n) => n + 1), 4500);
    }
    window.addEventListener("aegis:postgame", finish);
    return () => {
      window.removeEventListener("aegis:postgame", finish);
      clearTimeout(retry);
    };
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let gone = false;
    async function sync() {
      const [review, finished] = await Promise.allSettled([
        invoke<unknown>("reviewed_runs"),
        invoke<Ending[]>("finished_runs"),
      ]);
      if (gone) return;
      const saved = storedRuns();
      if (!saved) return;
      const issues: string[] = [];
      const raw = review.status === "fulfilled" ? review.value : undefined;
      const reviewedRows: Run[] = Array.isArray(raw)
        ? raw.filter(reviewed)
        : [];
      if (
        review.status === "rejected" ||
        (Array.isArray(raw) && raw.length !== reviewedRows.length)
      )
        issues.push(
          "Check reviewed-runs.json. Some reviewed runs could not be loaded.",
        );
      if (finished.status === "rejected")
        issues.push("Match history unavailable. Check the Dota feed in Setup.");
      const captures =
        finished.status === "fulfilled" && Array.isArray(finished.value)
          ? completedRuns(finished.value, entries)
          : [];
      setFacts(captures);
      adoptLastPlan("coach.05.");
      const known = new Set(
        [...captures, ...reviewedRows, ...saved].flatMap((r) =>
          r.matchId ? [r.matchId] : [],
        ),
      );
      const next = combineJournal(
        saved,
        reviewedRows,
        [
          ...unfinished(
            savedDetails(),
            known,
            live.current,
            Date.now(),
            new Set(Object.keys(scores)),
          ),
          ...captures,
        ],
        removedIds(),
      );
      warn(issues.join(" "));
      if (next.changed) save(next.saved);
      setAutomatic(next.automatic);
      if (entries.length) setLoaded(true);
    }
    sync().catch(() => {
      if (!gone)
        warn("Could not load all runs. Your saved records are unchanged.");
    });
    return () => {
      gone = true;
    };
  }, [entries, refresh, scores]);
  const find = useMemo(() => mentionFinder(entries), [entries]);
  const runs = useMemo(() => {
    const details = savedDetails(),
      shops = savedShops();
    const matches = new Map(facts.map((r) => [r.matchId, r]));
    const rows = [
      ...automatic.map((run) => ({ run, key: run.id! })),
      ...(journal ?? []).map((run, i) => ({ run, key: keyOf(run, i) })),
    ].map(({ run, key }): Row => {
      const fact = run.matchId ? matches.get(run.matchId) : undefined;
      return {
        ...withScore(enrich(run, fact, details, find), scores),
        shops: shopsFor(shops, { ...run, session: fact?.session }),
        key,
      };
    });
    // Newest first. Runs without a date keep their order at the end.
    return rows.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  }, [automatic, journal, facts, scores, find, refresh]);
  const wins = useMemo(() => {
    const count = new Map<string, number>();
    for (const run of runs)
      if (run.outcome === "Win")
        count.set(run.hero, (count.get(run.hero) ?? 0) + 1);
    return count;
  }, [runs]);
  const mark = useCallback((hero: string, on: boolean) => {
    const next = savedMarks();
    if (on) next.add(hero);
    else next.delete(hero);
    try {
      localStorage.setItem(markedKey, JSON.stringify([...next]));
      setMarked(next);
    } catch {
      warn("Could not save your marks. Check local storage.");
    }
  }, []);
  const again = useCallback(() => {
    update(storedRuns());
    reload((n) => n + 1);
  }, []);
  const won = useCallback(
    (hero: string) => wins.has(hero) || marked.has(hero),
    [wins, marked],
  );
  return {
    journal,
    automatic,
    setAutomatic,
    runs,
    loaded,
    save,
    remove,
    putBack,
    warning,
    /** Read the saved runs and finished matches again. */
    reload: again,
    wins,
    marked,
    mark,
    won,
  };
}
export type Journal = ReturnType<typeof useJournal>;
