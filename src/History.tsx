import { useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { ListChecks, Plus, Trash2 } from "lucide-react";
import type { Journal, Removal, Row } from "./journal";
import type { JournalRun as Run } from "./run-journal";
import type { Scores } from "./scores";
import { idOf, useLibrary } from "./reference";
import HeroWins from "./HeroWins";
import CourierGoal from "./CourierGoal";
import RunForm from "./RunForm";
import RunRow from "./RunRow";
import "./runs.css";
const fallbackHeroes = [
  "Arc Warden",
  "Axe",
  "Bex & Bogg",
  "Crystal Maiden",
  "Dark Seer",
  "Dawnbreaker",
  "Dazzle",
  "Gyrocopter",
  "Hoodwink",
  "Invoker",
  "Keeper of the Light",
  "Kez",
  "Kunkka",
  "Largo",
  "Legion Commander",
  "Lina",
  "Marci",
  "Mars",
  "Mirana",
  "Muerta",
  "Oracle",
  "Snapfire",
  "Sniper",
  "Spirit Breaker",
  "Techies",
  "Timbersaw",
  "Troll Warlord",
  "Ursa",
  "Venomancer",
  "Void Spirit",
  "Windranger",
];

const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

export default function History({
  scores,
  log,
}: {
  scores: Scores;
  log: Journal;
}) {
  const { journal, setAutomatic, runs, save, warning, reload } = log;
  useEffect(reload, [reload]);
  const { entries, find, inspect } = useLibrary();
  const library = useMemo(
    () => new Map(entries.map((e) => [idOf(e), e])),
    [entries],
  );
  const souvenirs = entries.filter(
    (e) => e.kind === "souvenir" && e.collection === "midway",
  );
  const roster = entries.filter(
    (e) => e.kind === "hero" && e.collection === "midway",
  );
  const heroes = roster.length ? roster.map((e) => e.name) : fallbackHeroes;
  const [marking, mark] = useState(false);
  const [adding, toggle] = useState(false);
  const [editing, edit] = useState<Row>();
  const [open, expand] = useState<string>();
  const [picking, pick] = useState(false);
  const [picked, choose] = useState<Set<string>>(new Set());
  const [removed, note] = useState<{ undo: Removal; count: number }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const winCount = runs.filter((r) => r.outcome === "Win").length;
  if (!journal)
    return (
      <p role="alert">
        Unable to read your local journal. Your stored runs have been left
        untouched.
      </p>
    );
  const chosen = runs.filter((r) => picked.has(r.key));
  // Heroes whose only recorded win is about to go, unless marked by hand.
  const unticked = [...new Set(chosen.map((r) => r.hero))].filter(
    (hero) =>
      log.wins.has(hero) &&
      !log.marked.has(hero) &&
      !runs.some(
        (r) => r.hero === hero && r.outcome === "Win" && !picked.has(r.key),
      ),
  );
  function stopPicking() {
    pick(false);
    choose(new Set());
  }
  function store(row: Run) {
    const rest = editing
      ? journal!.filter((r, i) => (r.id ?? "saved-" + i) !== editing.key)
      : journal!;
    if (!save([row, ...rest])) return;
    if (editing)
      setAutomatic((prev) => prev.filter((r) => r.id !== editing.id));
    edit(undefined);
    toggle(false);
    note(undefined);
  }
  return (
    <section className="history">
      {warning && <p role="alert">{warning}</p>}
      <div className="row runs-head">
        <div>
          <h1>Run journal</h1>
          <p>
            {runs.length} logged {runs.length === 1 ? "run" : "runs"} ·{" "}
            {winCount} {winCount === 1 ? "win" : "wins"}
          </p>
        </div>
        {picking ? (
          <div className="runs-tools">
            <button
              className="act"
              onClick={() =>
                choose(
                  picked.size === runs.length
                    ? new Set()
                    : new Set(runs.map((r) => r.key)),
                )
              }
            >
              {picked.size === runs.length ? "Select none" : "Select all"}
            </button>
            <button className="act" onClick={stopPicking}>
              Cancel
            </button>
            <button
              className="act danger"
              disabled={!chosen.length}
              onClick={() => dialog.current?.showModal()}
            >
              <Trash2 size={17} />
              {chosen.length ? "Delete " + chosen.length : "Delete"}
            </button>
          </div>
        ) : (
          <div className="runs-tools">
            {!!runs.length && (
              <button
                className="act icon"
                aria-label="Delete runs"
                title="Delete runs"
                onClick={() => {
                  pick(true);
                  toggle(false);
                  edit(undefined);
                }}
              >
                <Trash2 size={19} />
              </button>
            )}
            <button
              className="primary"
              onClick={() => {
                edit(undefined);
                toggle(!adding);
              }}
            >
              {adding ? (
                "Cancel"
              ) : (
                <>
                  <Plus size={17} /> Log run
                </>
              )}
            </button>
          </div>
        )}
      </div>
      <CourierGoal done={heroes.filter(log.won).length} total={heroes.length}>
        <button
          className="act"
          onClick={() => {
            mark(true);
            document.getElementById("heroes")?.scrollIntoView();
          }}
        >
          <ListChecks size={17} /> Mark heroes
        </button>
      </CourierGoal>
      {removed && (
        <div className="runs-undo" role="status">
          <span>Deleted {plural(removed.count, "run")} from the journal.</span>
          <button
            className="act"
            onClick={() => {
              if (log.putBack(removed.undo)) note(undefined);
            }}
          >
            Undo
          </button>
        </div>
      )}
      {picking && (
        <p className="runs-hint">Click the runs you want to delete.</p>
      )}
      {adding && (
        <RunForm
          key={editing?.key ?? "create"}
          editing={editing}
          heroes={heroes}
          souvenirs={souvenirs}
          save={store}
        />
      )}
      {!runs.length && (
        <p>
          {isTauri()
            ? "Finished Midway matches appear here by themselves."
            : "Log a run to start your history."}
        </p>
      )}
      <div className="runs">
        {runs.map((run) => (
          <RunRow
            key={run.key}
            run={run}
            hero={find("hero", run.hero)}
            library={library}
            open={open === run.key}
            picking={picking}
            picked={picked.has(run.key)}
            toggle={() => {
              if (!picking)
                return expand(open === run.key ? undefined : run.key);
              const next = new Set(picked);
              if (!next.delete(run.key)) next.add(run.key);
              choose(next);
            }}
            edit={() => {
              edit(run);
              expand(undefined);
              toggle(true);
              window.scrollTo(0, 0);
            }}
            inspect={inspect}
            scores={scores}
          />
        ))}
      </div>
      <HeroWins heroes={heroes} log={log} marking={marking} mark={mark} />
      <dialog
        ref={dialog}
        className="runs-confirm"
        aria-label="Delete runs"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div>
          <h2>Delete {plural(chosen.length, "run")}?</h2>
          <p>
            {chosen.length === 1 ? "It leaves" : "They leave"} the journal.
            Recordings and Dota’s saved match data stay on this PC.
          </p>
          {!!unticked.length && (
            <p>
              {unticked.join(", ")} will lose{" "}
              {unticked.length === 1 ? "its" : "their"} green check. Mark{" "}
              {unticked.length === 1 ? "the hero" : "those heroes"} by hand to
              keep it.
            </p>
          )}
          <footer>
            <button className="act" onClick={() => dialog.current?.close()}>
              Keep
            </button>
            <button
              className="act danger"
              onClick={() => {
                const undo = log.remove(chosen);
                dialog.current?.close();
                if (!undo) return;
                note({ undo, count: chosen.length });
                stopPicking();
                expand(undefined);
              }}
            >
              Delete {plural(chosen.length, "run")}
            </button>
          </footer>
        </div>
      </dialog>
    </section>
  );
}
