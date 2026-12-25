import { useState, useMemo } from "react";
import { Search, X } from "lucide-react";
import {
  Art,
  useLibrary,
  labels,
  normalize,
  idOf,
  type Entry,
} from "./reference";

export default function Library({
  initialKind,
  initialHero,
}: {
  initialKind: string;
  initialHero: string;
}) {
  const { entries, error, inspect } = useLibrary();
  const [source, select] = useState<Entry["collection"]>("midway");
  const [kind, choose] = useState(initialKind);
  const [hero, pick] = useState(initialHero);
  const [query, type] = useState("");
  const [category, filter] = useState("");
  const all = useMemo(
    () => entries.filter((e) => e.collection === source),
    [entries, source],
  );
  const kinds = [
    ...new Set([...Object.keys(labels), ...all.map((e) => e.kind)]),
  ].filter((k) => all.some((e) => e.kind === k));
  const active = kinds.includes(kind) ? kind : kinds[0];
  const roster = all.filter((e) => e.kind === "hero");
  const scoped = hero
    ? all.filter(
        (e) => e.kind === "hero" || e.hero === hero || e.pool?.includes(hero),
      )
    : all;
  const current = scoped.filter((e) => e.kind === active);
  const options = [
    ...new Set(current.map((e) => e.category).filter(Boolean) as string[]),
  ].sort();
  const q = normalize(query);
  const rows = current.filter(
    (e) =>
      (!category || category === e.category) &&
      (!q ||
        normalize([e.name, e.key, e.hero, e.category].join(" ")).includes(q)),
  );
  function reset() {
    type("");
    filter("");
  }
  return (
    <section className="library">
      <header>
        <div>
          <div className="eyebrow">Aegis compendium</div>
          <h1>Library</h1>
        </div>
        <div className="collections">
          {(["midway", "dota"] as const).map((s) => (
            <button
              key={s}
              aria-pressed={source === s}
              onClick={() => {
                select(s);
                reset();
                pick("");
                if (
                  !entries.some((e) => e.collection === s && e.kind === active)
                )
                  choose("hero");
              }}
            >
              {s === "dota" ? "Dota 2" : "Midway of Madness"}
            </button>
          ))}
        </div>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : !entries.length ? (
        <p>Loading library…</p>
      ) : !all.length ? (
        <p>
          Collection unavailable. Check the reference folder beside Aegis.exe.
        </p>
      ) : (
        <>
          <div className="kinds">
            {kinds.map((k) => (
              <button
                key={k}
                onClick={() => {
                  choose(k);
                  reset();
                  if (k === "hero") pick("");
                }}
                aria-pressed={k === active}
              >
                {labels[k] ?? k}
                <small>{scoped.filter((e) => e.kind === k).length}</small>
              </button>
            ))}
          </div>
          <div className="filters">
            <label>
              <Search size={18} />
              <input
                aria-label="Search library"
                value={query}
                onChange={(e) => type(e.target.value)}
                placeholder={
                  "Search " + (labels[active] ?? active).toLowerCase()
                }
              />
              {query && (
                <button aria-label="Clear search" onClick={() => type("")}>
                  <X size={17} />
                </button>
              )}
            </label>
            {source === "midway" && active !== "hero" && (
              <select
                aria-label="Hero pool"
                value={hero}
                onChange={(e) => {
                  pick(e.target.value);
                  reset();
                }}
              >
                <option value="">All heroes</option>
                {roster.map((h) => (
                  <option key={h.key}>{h.name}</option>
                ))}
              </select>
            )}
            {options.length > 1 && (
              <select
                aria-label="Filter categories"
                value={category}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">
                  {active === "hero" ? "All attributes" : "All categories"}
                </option>
                {options.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
          </div>
          {hero && (
            <div className="scope">
              <Art entry={roster.find((e) => e.name === hero)} />
              <div>
                <b>{hero}</b>
                <span>
                  {active === "item"
                    ? "Listed equipment and antiques. Other shop offers may appear."
                    : active === "souvenir"
                      ? "Main and flex souvenirs"
                      : "Hero abilities and secondary actions"}
                </span>
              </div>
              <button
                onClick={() => {
                  pick("");
                  reset();
                }}
                aria-label="Clear hero"
              >
                <X size={15} />
              </button>
            </div>
          )}
          {!rows.length && (
            <div className="empty">
              <p>No matches found.</p>
              <button
                className="primary"
                onClick={() => {
                  pick("");
                  reset();
                }}
              >
                Clear filters
              </button>
            </div>
          )}
          <div className={"gallery " + active}>
            {rows.map((e) => (
              <button key={idOf(e)} onClick={() => inspect(e)} title={e.name}>
                <Art entry={e} lazy tick />
                <b>{e.name}</b>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
