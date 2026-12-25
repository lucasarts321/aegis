import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Entry } from "./reference";
import type { Connection } from "./Link";
import type { Scan } from "./vision";
import { readBoardSouvenirs } from "./scoreboard-icons";
import { noteDetails, savedDetails, detailsFor } from "./run-details";
import {
  complete,
  readScoreboard,
  savedScores,
  saveScore,
  ScoreWatch,
  type Score,
} from "./scoreboard";

type Wanted = {
  match: string;
  hero: string;
  /** Lets the review copy keep the frame it was read from. */
  session: number;
  asked: boolean;
};
const lookFor = 5 * 60_000;

// The feed never carries the final counts. They are only on the scoreboard Dota
// opens after the match, so look for that one screen and then stop.
export function useScores(
  { feed, watch }: Pick<Connection, "feed" | "watch">,
  entries: Entry[],
) {
  const [scores, update] = useState(savedScores);
  const [wanted, want] = useState<Wanted>();
  const { signal, current, live } = feed;
  const over =
    watch && signal.midway && current?.match === signal.postGame
      ? signal.postGame
      : undefined;
  // A quick Continue, a crash or a disconnect can skip Dota's end-of-match
  // state. The scoreboard still names its match, so look for it regardless.
  const gone =
    watch &&
    current?.match &&
    !live &&
    !signal.problem &&
    !paused(signal.status)
      ? current.match
      : undefined;
  const last = over ?? gone;
  useEffect(() => {
    if (!last || !current || complete(savedScores()[last])) return;
    const start = () =>
      want((old) =>
        old?.match === last
          ? old
          : {
              match: last,
              hero: current.hero,
              session: current.session,
              asked: false,
            },
      );
    if (over) return start();
    const timer = window.setTimeout(start, 3000);
    return () => clearTimeout(timer);
  }, [last, !!over]);
  // Play needs the reader. Pausing shop reading stops this too.
  const stop = !!wanted && (!!live || (!wanted.asked && !watch));
  useEffect(() => {
    if (stop) want(undefined);
  }, [stop]);
  // The match itself is still on screen until Dota returns to its menu.
  const looking = !!wanted && !stop && signal.postGame !== wanted.match;
  useEffect(() => {
    if (!wanted || !looking) return;
    const { match, hero, session } = wanted;
    const heroes = entries
      .filter((e) => e.kind === "hero" && e.collection === "midway")
      .map((e) => e.name);
    const reader = new ScoreWatch(match, hero);
    const until = Date.now() + lookFor;
    const souvenirs = new Set<string>();
    let gone = false,
      timer: number,
      found = false;
    async function look() {
      let done = false;
      try {
        // Menu screens are never saved. Only a second look at the right
        // scoreboard goes into a recording.
        const scan = await invoke<Scan>("scan_dota", {
          reviewSession: found ? session : 0,
        });
        if (gone) return;
        const board = readScoreboard(scan, heroes);
        found = board?.match === match;
        const column = found && board!.columns.get(hero);
        if (column)
          for (const e of await readBoardSouvenirs(scan, entries, hero, column))
            souvenirs.add([e.collection, e.kind, e.key].join("/"));
        if (gone) return;
        const before = Object.keys(reader.score).length;
        done = reader.step(board);
        // Keep each number as soon as it is sure. The screen can close early.
        if (done || Object.keys(reader.score).length > before) {
          keepSouvenirs(match, hero, session, [...souvenirs]);
          update(saveScore(match, reader.score));
        }
      } catch {
        // Dota is behind another window, or a scan is still running.
        if (gone) return;
      }
      if (done || Date.now() > until) want(undefined);
      else timer = window.setTimeout(look, found ? 250 : 700);
    }
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [wanted, looking, entries]);
  return {
    scores,
    looking: wanted?.match,
    ask: (match: string, hero: string, asked = true) =>
      want({ match, hero, session: 0, asked }),
    cancel: () => want(undefined),
  };
}
const paused = (status: string) =>
  ["Game paused", "Recording paused", "GSI unavailable"].includes(status);

/** Adds souvenirs seen on the scoreboard to what was read during play. */
function keepSouvenirs(
  match: string,
  hero: string,
  session: number,
  seen: string[],
) {
  if (!seen.length) return;
  const old = detailsFor(savedDetails(), match, session || undefined);
  const souvenirs = [...new Set([...(old?.souvenirs ?? []), ...seen])];
  if (souvenirs.length === old?.souvenirs.length) return;
  noteDetails({
    match,
    hero,
    session: old?.session ?? (session || Number(match)),
    souvenirs,
  });
}
export type Scores = ReturnType<typeof useScores>;
export type { Score };
