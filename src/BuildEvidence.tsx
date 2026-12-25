import { BookOpenCheck, ChevronDown, Gem, ArrowUpRight } from "lucide-react";
import { Art, idOf, type Entry } from "./reference";
import type { Build } from "./community";
import type { RunContext } from "./context";
import { defaultDifficulty, type Evidence } from "./patterns";
import "./evidence.css";

const amount = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("en-US");
export default function BuildEvidence({
  context,
  builds,
  evidence,
  hero,
  souvenirs,
  active,
  update,
  openCommunity,
}: {
  context: RunContext;
  builds: Build[];
  evidence?: Evidence;
  hero: string;
  souvenirs: Entry[];
  active: Entry[];
  update: (c: RunContext) => void;
  openCommunity: () => void;
}) {
  const difficulty = context.difficulty ?? defaultDifficulty;
  const enabled = context.community !== false;
  const first =
    souvenirs.find((e) => context.opener === idOf(e)) ??
    (souvenirs.length === 1 ? souvenirs[0] : undefined);
  const full = context.fullSockets ?? [];
  const links = new Set(evidence?.links);
  const rows = builds.filter(
    (b) =>
      b.hero === hero &&
      b.enabled &&
      b.difficulty === difficulty &&
      first &&
      b.souvenirs.includes(first.name) &&
      (!b.opener || first.name === b.opener) &&
      links.delete(b.url),
  );
  const summary = !enabled
    ? "Off"
    : !first
      ? "Choose a first souvenir"
      : !rows.length
        ? "No matching builds"
        : rows.length + " matching " + (rows.length === 1 ? "build" : "builds");
  return (
    <details className="mc-evidence">
      <summary>
        <BookOpenCheck size={17} />
        <b>Community</b>
        <span>Difficulty {difficulty}</span>
        <strong>{summary}</strong>
        {evidence?.notes[0] && <small>{evidence.notes[0]}</small>}
        <ChevronDown size={16} />
      </summary>
      <div className="me-body">
        <div className="me-controls">
          <label>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) =>
                update({ ...context, community: e.currentTarget.checked })
              }
            />{" "}
            Use community builds
          </label>
          <label>
            Difficulty{" "}
            <select
              aria-label="Run difficulty"
              value={difficulty}
              onChange={(e) =>
                update({ ...context, difficulty: Number(e.target.value) })
              }
            >
              {Array.from({ length: 99 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i === 4 ? "5 · Puppet King" : "Level " + (i + 1)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={openCommunity}>
            Manage builds <ArrowUpRight size={15} />
          </button>
        </div>
        {!evidence ? (
          <p>
            {enabled
              ? first
                ? "No enabled " +
                  hero +
                  " builds with " +
                  first.name +
                  " at difficulty " +
                  difficulty +
                  "."
                : "Set the first souvenir to match this run with saved builds."
              : "Community suggestions are off for this run."}
          </p>
        ) : (
          <>
            <p>
              {hero} · {first?.name} · Difficulty {difficulty}.{" "}
              {evidence.patterns.length
                ? "Repeated choices can break close ties."
                : "No repeated choices yet. Add a second matching run to influence item ranking."}{" "}
              Damage describes each recorded run.
            </p>
            {evidence.patterns.length > 0 && (
              <div className="me-repeats">
                {evidence.patterns.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            )}
            <div className="me-table">
              <div>
                <span>Source</span>
                <span>Total damage</span>
                <span>Boss</span>
                <span>Final boss</span>
              </div>
              {rows.map((r) => (
                <div key={r.url}>
                  <b>{r.title || new URL(r.url).hostname}</b>
                  <span>{amount(r.damage)}</span>
                  <span>{amount(r.boss)}</span>
                  <span>{amount(r.finalBoss)}</span>
                </div>
              ))}
            </div>
            {evidence.notes.slice(1).map((t) => (
              <p key={t}>{t}</p>
            ))}
          </>
        )}
        {active.length > 0 && (
          <div className="me-sockets">
            <p>
              <Gem size={14} /> Mark items with full sockets to skip them for
              Item Base Stats.
            </p>
            <div>
              {active.map((e) => {
                const id = idOf(e),
                  on = full.includes(id);
                return (
                  <button
                    type="button"
                    key={id}
                    aria-label={"Full sockets on " + e.name}
                    aria-pressed={on}
                    onClick={() =>
                      update({
                        ...context,
                        fullSockets: on
                          ? full.filter((k) => k !== id)
                          : [...full, id],
                      })
                    }
                  >
                    <Art entry={e} />
                    {e.name}
                    {on ? " · Full" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
