import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  Check,
  ChevronDown,
  CircleHelp,
  Pencil,
  ScanLine,
  Trophy,
  X,
} from "lucide-react";
import type { Row } from "./journal";
import type { Scores } from "./scores";
import { gaps, type Gap } from "./run-details";
import { Art, type Entry } from "./reference";
import RunReview from "./RunReview";
import RunDamage from "./RunDamage";

export const stats = {
  damage: "Damage",
  boss: "Boss damage",
  kills: "Kills",
  deaths: "Deaths",
  taken: "Damage taken",
} as const;
type Stat = keyof typeof stats;
const show = (run: Row, key: Stat) =>
  run[key] ? Number(run[key]).toLocaleString("en-US") : "—";

const gapNames: Record<Gap, string> = {
  result: "result",
  counts: "final counts",
  souvenirs: "souvenirs",
  first: "which souvenir was first",
  items: "final items",
};
const help: Record<Exclude<Gap, "counts">, string> = {
  result:
    "Dota or Aegis closed before the result came in. Set it with Edit run.",
  souvenirs:
    "No souvenirs were read. Read the scoreboard, or add them with Edit run.",
  first: "Pick your first souvenir with Edit run.",
  items: "No final items were seen. Write them in the notes with Edit run.",
};

export default function RunRow({
  run,
  hero,
  library,
  open,
  toggle,
  picking,
  picked,
  edit,
  inspect,
  scores,
}: {
  run: Row;
  hero?: Entry;
  library: Map<string, Entry>;
  open: boolean;
  toggle: () => void;
  picking: boolean;
  picked: boolean;
  edit: () => void;
  inspect: (entry: Entry) => void;
  scores: Scores;
}) {
  const list = (ids?: string[]) =>
    (ids ?? []).flatMap((id) => library.get(id) ?? []);
  const first = run.opener ? library.get(run.opener) : undefined;
  const souvenirs = [
    ...(first ? [first] : []),
    ...list(run.souvenirs).filter((e) => e !== first),
  ];
  const items = list(run.gear);
  const missing = gaps(run);
  const tone =
    run.outcome === "Win" ? "win" : run.outcome === "Loss" ? "loss" : "unknown";
  const chip = (entry: Entry, note?: ReactNode, key: string = entry.key) => (
    <button key={key} className="run-chip" onClick={() => inspect(entry)}>
      <Art entry={entry} />
      <span>
        <b>{entry.name}</b>
        {note && <small>{note}</small>}
      </span>
    </button>
  );
  const notes = run.notes
    .replace(run.matchId ? "Match " + run.matchId + ". " : "", "")
    .replace(/\s*Observed build · .*$/, "");
  const canRead = isTauri() && !!run.matchId;
  return (
    <article data-tone={tone} data-picked={picking && picked}>
      <button
        className="run-row"
        aria-expanded={picking ? undefined : open}
        aria-pressed={picking ? picked : undefined}
        aria-label={
          (picking ? "Select " : "") +
          run.hero +
          ", " +
          run.outcome.toLowerCase()
        }
        onClick={toggle}
      >
        {picking && (
          <span className="run-pick" aria-hidden="true">
            {picked && <Check size={16} strokeWidth={3} />}
          </span>
        )}
        <Art entry={hero} className="run-hero" />
        <span className="run-title">
          <b>{run.hero}</b>
          <small>{run.source.replace(/ · GSI\b/, "")}</small>
        </span>
        <strong className="run-result" data-result={run.outcome}>
          {tone === "win" ? (
            <Trophy size={15} />
          ) : tone === "loss" ? (
            <X size={15} />
          ) : (
            <CircleHelp size={15} />
          )}
          {run.outcome === "Result unknown" ? "Unknown" : run.outcome}
        </strong>
        <span className="run-arts" data-kind="souvenirs">
          <small>Souvenirs</small>
          <span>
            {souvenirs.map((e) => (
              <Art
                key={e.key}
                entry={e}
                className={e === first ? "first" : ""}
              />
            ))}
            {!souvenirs.length && "—"}
          </span>
        </span>
        <span className="run-arts" data-kind="items">
          <small>Final items</small>
          <span>
            {items.map((e, i) => (
              <Art key={i} entry={e} />
            ))}
            {!items.length && "—"}
          </span>
        </span>
        <span className="run-stats">
          {(["damage", "boss", "kills"] as const).map((k) => (
            <span key={k}>
              <small>{stats[k]}</small>
              <b>{show(run, k)}</b>
            </span>
          ))}
        </span>
        {!picking && <ChevronDown className="run-more" size={19} />}
      </button>
      {!!missing.length && !open && !picking && (
        <p className="run-gap">
          Missing: {missing.map((g) => gapNames[g]).join(", ")}
        </p>
      )}
      {open && !picking && (
        <div className="run-detail">
          <div className="numbers">
            {(Object.keys(stats) as Stat[]).map((k) => (
              <div key={k}>
                <small>{stats[k]}</small>
                <b>{show(run, k)}</b>
              </div>
            ))}
          </div>
          {!!missing.length && (
            <div className="run-missing" role="status">
              {scores.looking && scores.looking === run.matchId ? (
                <p>
                  <span>
                    Looking for this scoreboard. Open match {run.matchId} in
                    Dota and keep it in front for a few seconds.
                  </span>
                  <button className="act" onClick={scores.cancel}>
                    Stop looking
                  </button>
                </p>
              ) : (
                (missing.includes("counts") ||
                  (canRead && missing.includes("souvenirs"))) && (
                  <p>
                    <span>
                      {missing.includes("counts")
                        ? "Some final counts are missing. "
                        : ""}
                      {canRead
                        ? "Open this match’s scoreboard in Dota and Aegis can read it."
                        : "Add them with Edit run."}
                    </span>
                    {canRead && (
                      <button
                        className="act"
                        onClick={() => scores.ask(run.matchId!, run.hero)}
                      >
                        <ScanLine size={16} /> Read scoreboard
                      </button>
                    )}
                  </p>
                )
              )}
              {missing.map(
                (g) =>
                  g !== "counts" && (
                    <p key={g}>
                      <span>{help[g]}</span>
                    </p>
                  ),
              )}
            </div>
          )}
          <RunDamage run={run} />
          {!!run.shops?.length && (
            <RunReview boards={run.shops} library={library} />
          )}
          {!!souvenirs.length && (
            <section>
              <h3>Souvenirs</h3>
              <div className="run-chips" data-kind="souvenirs">
                {souvenirs.map((e) =>
                  chip(e, e === first ? "First souvenir" : ""),
                )}
              </div>
            </section>
          )}
          {!!items.length && (
            <section>
              <h3>Final items</h3>
              <div className="run-chips" data-kind="items">
                {(run.gear ?? []).map((id, i) => {
                  const e = library.get(id);
                  return (
                    e && chip(e, run.augments?.[id]?.join(" · "), e.key + i)
                  );
                })}
              </div>
            </section>
          )}
          {notes && (
            <section>
              <h3>Notes</h3>
              <p>{notes}</p>
            </section>
          )}
          <footer>
            {run.matchId && <span>Match {run.matchId}</span>}
            <button className="act" onClick={edit}>
              <Pencil size={15} /> Edit run
            </button>
          </footer>
        </div>
      )}
    </article>
  );
}
