import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crown,
  ExternalLink,
  Gem,
  RefreshCw,
  Square,
  Trophy,
} from "lucide-react";
import { Art, useLibrary } from "./reference";
import { isComplete, openDotaId, type Build } from "./community";
import type { Wins } from "./wins";
import "./wins.css";

type Props = { wins: Wins; openSource: (url: string) => Promise<void> };
const count = (n: number, s: string) =>
  n.toLocaleString("en-US") +
  " " +
  s +
  (n === 1 ? "" : s === "match" ? "es" : "s");
const clock = (seconds: number) =>
  Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// Equipment frequencies describe the selected sample. Each match gets one vote
// per item regardless of duplicate slots, duration or a missing damage value.
function equipment(rows: Build[]) {
  const hits = new Map<string, number>();
  for (const b of rows)
    for (const item of new Set(b.items))
      hits.set(item, 1 + (hits.get(item) ?? 0));
  return [...hits]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6);
}

function Item({
  name,
  kind = "item",
  caption,
  stats = false,
}: {
  name: string;
  kind?: "item" | "souvenir";
  caption?: string;
  stats?: boolean;
}) {
  const { find, inspect } = useLibrary();
  const entry = find(kind, name);
  const label = [name, caption, stats ? "Item Base Stats" : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={"ow-item ow-" + kind}
      disabled={!entry}
      onClick={() => entry && inspect(entry)}
    >
      <Art entry={entry} />
      {stats && <Gem size={15} />}
      <span>
        {name}
        {caption && <strong>{caption}</strong>}
      </span>
    </button>
  );
}

function Result({
  build: b,
  openSource,
  enabled,
}: {
  build: Build;
  openSource: Props["openSource"];
  enabled: boolean;
}) {
  const [error, fail] = useState("");
  const level =
    b.difficulty === 5
      ? "Puppet King · 5"
      : b.difficulty
        ? "Difficulty " + b.difficulty
        : "Difficulty unknown";
  const eligible = b.enabled && isComplete(b);
  const stats = [
    ["Total damage", b.damage],
    ["Boss damage", b.boss],
    ["Final boss", b.finalBoss],
  ] as const;
  return (
    <div className="ow-result">
      <div className="ow-info">
        <b data-king={b.difficulty === 5}>
          {b.difficulty === 5 && <Crown size={14} />}
          {level}
        </b>
        {b.seconds && <span>{clock(b.seconds)}</span>}
        <span className="ow-eligible" data-ok={eligible && enabled}>
          {!eligible
            ? "Reference only"
            : enabled
              ? "Eligible for Coach"
              : "Coach disabled"}
        </span>
        <button
          type="button"
          onClick={async () => {
            fail("");
            try {
              await openSource(b.url);
            } catch (e) {
              fail(String(e));
            }
          }}
          title={b.url}
          className="ow-source"
        >
          Match {openDotaId(b.url)} <ExternalLink size={13} />
        </button>
      </div>
      {error && (
        <div role="alert" className="cb-err">
          {error}
        </div>
      )}
      <div className="ow-loadout">
        {b.items.map((n) => (
          <Item key={n} name={n} stats={b.statsOn.includes(n)} />
        ))}
        {!b.items.length && <p>Equipment unavailable.</p>}
      </div>
      {b.souvenirs.length ? (
        <div className="ow-relics">
          {b.souvenirs.map((n) => (
            <Item
              key={n}
              name={n}
              kind="souvenir"
              caption={b.opener === n ? "First souvenir" : undefined}
            />
          ))}
        </div>
      ) : (
        <p>Souvenirs unknown</p>
      )}
      {!!b.statsOn.length && (
        <p className="ow-stats">
          <Gem size={14} /> Item Base Stats on {b.statsOn.join(", ")}
        </p>
      )}
      {stats.some(([, n]) => n !== null) && (
        <div className="ow-damage">
          {stats.map(([name, n]) => (
            <span key={name}>
              {name} <b>{n?.toLocaleString("en-US") ?? "—"}</b>
            </span>
          ))}
        </div>
      )}
      {b.notes && (
        <p className="ow-notes">
          {b.notes
            .split(/(Valve metadata|DC Build Brain)/g)
            .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}
        </p>
      )}
    </div>
  );
}

type Scope = "king" | "all" | "unknown" | "ready";
function Explorer({
  byHero,
  enabled,
  openSource,
}: {
  byHero: Map<string, Build[]>;
  enabled: boolean;
  openSource: Props["openSource"];
}) {
  const { find } = useLibrary();
  const [selected, select] = useState("");
  const [choice, setScope] = useState<Scope>();
  const [position, jump] = useState(0);
  const heroes = [...byHero.keys()];
  const scope =
    choice ??
    ([...byHero.values()].some((rs) => rs.some((b) => b.difficulty === 5))
      ? "king"
      : "all");
  const visible = (b: Build) =>
    scope === "all" ||
    (scope === "king"
      ? b.difficulty === 5
      : scope === "unknown"
        ? b.difficulty == null
        : b.enabled && isComplete(b));
  const first = heroes.find((hero) => byHero.get(hero)?.some(visible));
  const hero = byHero.has(selected) ? selected : (first ?? heroes[0]);
  const all = byHero.get(hero) ?? [];
  const rows = all.filter(visible);
  const index = Math.min(position, rows.length - 1);
  const row = rows[index];
  const popular = equipment(rows);
  function pick(value: string) {
    select(value);
    jump(0);
  }
  return (
    <div className="ow-explorer">
      <div className="ow-picker">
        <div className="ow-selectors">
          <select
            aria-label="Winning hero"
            value={hero ?? ""}
            onChange={(e) => pick(e.target.value)}
          >
            {heroes.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Winning builds"
            value={scope}
            onChange={(e) => {
              if (hero) select(hero);
              setScope(e.currentTarget.value as Scope);
              jump(0);
            }}
          >
            <option value="king">Puppet King</option>
            <option value="all">All wins</option>
            <option value="ready">Coach eligible</option>
            <option value="unknown">Unknown difficulty</option>
          </select>
        </div>
        <div className="ow-roster">
          {heroes.map((name) => {
            const size = byHero.get(name)!.filter(visible).length;
            const label = name + " · " + count(size, "win");
            return (
              <button
                type="button"
                title={label}
                key={name}
                aria-label={label}
                data-empty={!size}
                aria-pressed={name === hero}
                onClick={() => pick(name)}
              >
                <Art entry={find("hero", name)} tick />
                <span>{size.toLocaleString("en-US")}</span>
              </button>
            );
          })}
        </div>
        <small>
          Counts follow the selected filter. Only wins with known difficulty,
          gear and souvenirs can inform recommendations.
        </small>
        <small className="ow-method">
          AEGIS checks DC Build Brain replay results against OpenDota.
          Auto-refresh checks at startup and every six hours while the app is
          open.
        </small>
      </div>
      <div className="ow-detail">
        <div className="ow-hero">
          <Art entry={find("hero", hero)} />
          <h3>{hero}</h3>
          <span>{count(rows.length, "win")}</span>
        </div>
        {!row ? (
          <div className="ow-no-results">
            <p>
              {all.length
                ? "No matching wins for " + hero + "."
                : "No wins recorded for " + hero + " yet."}
            </p>
            {!!all.length && (
              <button
                className="cb-add"
                onClick={() => {
                  setScope("all");
                  jump(0);
                }}
              >
                Show all {hero} wins
              </button>
            )}
          </div>
        ) : (
          <>
            {rows.length > 1 && !!popular.length && (
              <div className="ow-common">
                <b>Most frequent equipment</b>
                <div>
                  {popular.map(([name, n]) => (
                    <Item
                      key={name}
                      name={name}
                      caption={n + " / " + rows.length}
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="ow-pager">
              <b>Final equipment</b>
              {rows.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous win"
                    disabled={!index}
                    onClick={() => jump(index - 1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span aria-live="polite">
                    {index + 1} / {rows.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Next win"
                    disabled={index === rows.length - 1}
                    onClick={() => jump(index + 1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </>
              )}
            </div>
            <Result
              key={hero + row.url}
              build={row}
              enabled={enabled}
              openSource={openSource}
            />
          </>
        )}
      </div>
    </div>
  );
}

export default function WinsPanel({ wins, openSource }: Props) {
  const { entries } = useLibrary();
  const [open, expand] = useState(false);
  const [pending, wait] = useState(false);
  const [error, fail] = useState("");
  const { byHero, played, king, ready, royalHeroes } = useMemo(() => {
    const byHero = new Map<string, Build[]>();
    for (const e of entries)
      if (e.kind === "hero" && e.collection === "midway")
        byHero.set(e.name, []);
    const played = new Set<string>(),
      king = new Set<string>(),
      royalHeroes = new Set<string>();
    let ready = 0;
    for (const b of wins.builds) {
      const rows = byHero.get(b.hero);
      if (!rows) continue;
      rows.push(b);
      played.add(b.url);
      if (b.difficulty === 5) {
        king.add(b.url);
        royalHeroes.add(b.hero);
      }
      if (b.enabled && isComplete(b)) ready++;
    }
    return {
      byHero,
      played: played.size,
      king: king.size,
      ready,
      royalHeroes: royalHeroes.size,
    };
  }, [entries, wins.builds]);
  const covered = [...byHero.values()].filter((list) => list.length > 0).length;
  async function run(fn: () => Promise<void>) {
    fail("");
    wait(true);
    try {
      await fn();
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="ow" aria-label="OpenDota wins">
      <div className="ow-head">
        <div className="ow-title">
          <Trophy size={21} />
          <div>
            <div className="ow-credit">
              <h2>OpenDota wins</h2>
              <button
                type="button"
                title="Open the replay index on GitHub"
                onClick={() =>
                  void run(() =>
                    openSource(
                      "https://github.com/madonchik123/dc-build-brain",
                    ),
                  )
                }
              >
                Via DC Build Brain <ExternalLink size={12} />
              </button>
            </div>
            <p role="status">
              {wins.busy
                ? wins.status || "Checking public matches…"
                : wins.status ||
                  (wins.updated
                    ? "Updated " + when(wins.updated)
                    : "Find winning Midway builds for all heroes.")}
            </p>
          </div>
        </div>
        <div className="ow-actions">
          <label title="Check public matches at startup and every six hours while AEGIS is open.">
            <input
              type="checkbox"
              aria-label="Auto-refresh wins"
              checked={wins.automatic}
              disabled={pending}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                void run(() => wins.setAutomatic(on));
              }}
            />{" "}
            Auto-refresh
          </label>
          <label title="Let eligible OpenDota wins inform your recommendations.">
            <input
              type="checkbox"
              aria-label="Use wins in Coach"
              checked={wins.enabled}
              disabled={pending}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                void run(() => wins.setEnabled(on));
              }}
            />{" "}
            Use in Coach
          </label>
          <button
            type="button"
            className="cb-add"
            disabled={pending}
            onClick={() => void run(wins.busy ? wins.stop : wins.refresh)}
          >
            {wins.busy ? (
              <>
                <Square size={13} /> Stop refresh
              </>
            ) : (
              <>
                <RefreshCw size={14} /> Refresh wins
              </>
            )}
          </button>
        </div>
      </div>
      {wins.busy && <progress aria-label="Checking public matches" />}
      {(wins.error || error) && (
        <div role="alert" className="cb-err">
          {error || wins.error}
        </div>
      )}
      <div className="ow-summary">
        <div className="ow-count">
          <span>{count(played, "match")}</span>
          <span>{count(wins.builds.length, "build")}</span>
          <span>{ready.toLocaleString("en-US")} eligible</span>
        </div>
        <div className="ow-coverage">
          <div className="ow-count">
            <span>
              {covered} / {byHero.size} heroes
            </span>
            <span title={count(king, "match") + " at verified difficulty 5"}>
              <Crown size={14} /> {royalHeroes}{" "}
              {royalHeroes === 1 ? "hero" : "heroes"} on Puppet King
            </span>
          </div>
          <div className="ow-meter" aria-hidden>
            {[...byHero.keys()].map((hero, i) => (
              <i
                key={hero}
                data-kind={
                  i < royalHeroes ? "king" : i < covered ? "other" : ""
                }
              />
            ))}
          </div>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="ow-panel"
          onClick={() => expand(!open)}
        >
          {open ? "Hide wins" : "Browse wins"} <ChevronDown size={16} />
        </button>
      </div>
      <div id="ow-panel" hidden={!open}>
        {open && (
          <Explorer
            byHero={byHero}
            enabled={wins.enabled}
            openSource={openSource}
          />
        )}
      </div>
    </section>
  );
}
