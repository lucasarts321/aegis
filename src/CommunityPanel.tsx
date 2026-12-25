import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Bookmark,
  BookOpenCheck,
  Check,
  ChevronDown,
  ExternalLink,
  FileText,
  Gem,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Art, normalize, useLibrary, type Entry } from "./reference";
import { isInventoryOnly } from "./strategy";
import {
  examples,
  isComplete,
  isGuide,
  openDotaId,
  newBuild,
  normalizeLink,
  validateBuild,
  type Build,
} from "./community";
import { parseReport } from "./report-text";
import MatchImport from "./MatchImport";
import "./community.css";

import type { Wins } from "./wins";
import WinsPanel from "./WinsPanel";
import { AugmentBrowser } from "./AugmentIntel";
import type { Book } from "./intelligence";
type Props = {
  book?: Book;
  wins: Wins;
  builds: Build[];
  save: (next: Build[]) => Promise<void>;
  openSource: (url: string) => Promise<void>;
  error: string;
};
type Save = (row: Build) => Promise<void>;
const sample = (b: Build) => examples.some((e) => e.url === b.url);
const host = (b: Build) => new URL(b.url).hostname;
const heading = (b: Build) =>
  b.title ||
  (b.hero ? b.hero + (isGuide(b.url) ? " guide" : " build") : host(b));
const runTime = (seconds?: number | null) =>
  seconds
    ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
    : "";

const difficultyLabel = (n?: number | null) =>
  n
    ? "Difficulty " + n + (n === 5 ? " · Puppet King" : "")
    : "Difficulty unknown";
const amount = (n?: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US");
const niceError = (value: unknown) =>
  value instanceof Error ? value.message : String(value);

function Switch({
  on,
  label,
  change,
  disabled = false,
}: {
  on: boolean;
  label: string;
  change: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="cb-switch"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={change}
    >
      <i aria-hidden />
      {label}
    </button>
  );
}

// Filter locally and select only catalog names so saved rows round-trip through the planner.
function Choose({
  hero,
  kind,
  names,
  change,
}: {
  hero: string;
  kind: "item" | "souvenir";
  names: string[];
  change: (names: string[]) => void;
}) {
  const { entries, find } = useLibrary();
  const [open, expand] = useState(false);
  const [search, type] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const label = kind === "item" ? "Equipment" : "Souvenirs";
  const limit = kind === "item" ? 9 : 12;
  const full = names.length >= limit;
  const list = useMemo(() => {
    const map = new Map<string, Entry>();
    for (const e of entries) {
      if (
        e.kind !== kind ||
        e.category === "Revive" ||
        e.category === "Recipe" ||
        isInventoryOnly(e)
      )
        continue;
      if (!map.has(e.name) || e.collection === "midway") map.set(e.name, e);
    }
    const order = (e: Entry) =>
      e.hero === hero || e.pool?.includes(hero)
        ? 0
        : e.collection === "midway"
          ? 1
          : 2;
    return Array.from(map.values()).sort(
      (a, b) => order(a) - order(b) || a.name.localeCompare(b.name),
    );
  }, [entries, kind, hero]);
  const query = normalize(search);
  const candidates = list.filter(
    (e) =>
      !names.includes(e.name) &&
      (!search.trim() || normalize(e.name).includes(query)),
  );
  function add(e: Entry) {
    change([...names, e.name]);
    type("");
    if (names.length + 1 >= limit) expand(false);
    else ref.current?.focus();
  }
  return (
    <section className="cb-select">
      <div className="cb-between">
        <b>
          {label}{" "}
          <small>
            {" "}
            {names.length} / {limit}
          </small>
        </b>
        <button
          type="button"
          className="cb-add"
          aria-expanded={open}
          disabled={full}
          onClick={() => {
            expand(!open);
            type("");
          }}
        >
          {open ? <Check size={14} /> : <Plus size={14} />}
          {open ? "Done" : "Add " + label.toLowerCase()}
        </button>
      </div>
      {names.length > 0 && (
        <div className="cb-tags">
          {names.map((n) => (
            <button
              type="button"
              key={n}
              onClick={() => change(names.filter((m) => m !== n))}
              aria-label={"Remove " + n}
              title={"Remove " + n}
            >
              <Art entry={find(kind, n)} />
              {n}
              <X size={12} />
            </button>
          ))}
        </div>
      )}
      {open && (
        <div className="cb-pick">
          <div className="cb-field">
            <Search size={15} />
            <input
              type="search"
              aria-label={"Find " + label.toLowerCase()}
              autoFocus
              value={search}
              ref={ref}
              placeholder={"Find " + label.toLowerCase()}
              onChange={(e) => type(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (candidates[0]) add(candidates[0]);
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  expand(false);
                }
              }}
            />
          </div>
          <div className="cb-results" key={query}>
            {candidates.map((e) => (
              <button
                type="button"
                key={e.name}
                onClick={() => add(e)}
                aria-label={"Select " + e.name}
              >
                <Art entry={e} lazy />
                {e.name}
              </button>
            ))}
            {!candidates.length && <small>No matches</small>}
          </div>
        </div>
      )}
    </section>
  );
}

function Open({
  url,
  openSource,
  label,
}: {
  url: string;
  openSource: Props["openSource"];
  label: string;
}) {
  const [failed, set] = useState("");
  return (
    <>
      <button
        type="button"
        title={url}
        onClick={async () => {
          set("");
          try {
            await openSource(url);
          } catch (e) {
            set(niceError(e));
          }
        }}
        className="cb-source"
      >
        {label}
        <ExternalLink size={14} />
      </button>
      {failed && (
        <span role="alert" className="cb-err">
          {failed}
        </span>
      )}
    </>
  );
}

function parseTime(s: string) {
  if (!s.trim()) return null;
  const m = s.trim().match(/^(\d{1,4}):([0-5]\d)$/);
  if (
    !m ||
    Number(m[1]) * 60 + Number(m[2]) > 86400 ||
    (!Number(m[1]) && !Number(m[2]))
  )
    throw Error("Enter a run time between 0:01 and 1440:00.");
  return Number(m[1]) * 60 + Number(m[2]);
}

const stats = [
  ["damage", "Total damage"],
  ["boss", "Boss damage"],
  ["finalBoss", "Final boss"],
] as const;

type Review = { row: Build; existing: boolean; duplicate?: boolean };

function Editor({
  review,
  save,
  busy,
  cancel,
  openSource,
}: {
  review: Review;
  save: Save;
  busy: boolean;
  cancel: () => void;
  openSource: Props["openSource"];
}) {
  const { entries } = useLibrary();
  const [b, set] = useState(review.row);
  const [use, enable] = useState(!isComplete(review.row) || review.row.enabled);
  const [time, clock] = useState(runTime(b.seconds));
  const [report, type] = useState("");
  const [notice, note] = useState("");
  const [error, fail] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const guide = isGuide(b.url);
  const matchId = openDotaId(b.url);
  const complete = !guide && isComplete(b);
  useLayoutEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function patch(fields: Partial<Build>) {
    fail("");
    set((prev) => {
      const next = { ...prev, ...fields };
      next.statsOn = next.statsOn.filter((n) => next.items.includes(n));
      return next;
    });
  }
  function extract() {
    const fields = parseReport(report, entries);
    const n = Object.keys(fields).length;
    if (!n) {
      note(
        report.length > 120000
          ? "Paste up to 120,000 characters."
          : "No recognized fields. Try the labels shown in the example or enter details below.",
      );
      return;
    }
    if (fields.seconds) clock(runTime(fields.seconds));
    patch(fields);
    note(
      "Filled " +
        n +
        (n === 1 ? " field." : " fields.") +
        " Check the values below before saving.",
    );
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    try {
      const row = validateBuild(
        { ...b, seconds: parseTime(time), enabled: use && complete },
        entries,
      );
      await save(row);
    } catch (err) {
      fail(niceError(err));
    }
  }
  const heroes = entries
    .filter((e) => e.kind === "hero" && e.collection === "midway")
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <dialog
      ref={modal}
      className="cb-modal"
      aria-labelledby="cb-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) cancel();
      }}
    >
      <form onSubmit={submit}>
        <header className="cb-between">
          <div>
            <h2 id="cb-title">
              {review.existing ? "Edit build" : "Add build"}
            </h2>
            <Open openSource={openSource} url={b.url} label={host(b)} />
          </div>
          <button
            type="button"
            aria-label="Close editor"
            disabled={busy}
            onClick={cancel}
          >
            <X size={19} />
          </button>
        </header>
        <fieldset disabled={busy}>
          {review.duplicate && (
            <div className="cb-message" role="status">
              Link already saved. Changes will update this build.
            </div>
          )}
          {sample(b) && (
            <div className="cb-message">
              This source matches a bundled example. Review the details before
              saving.
            </div>
          )}
          {matchId && (
            <MatchImport
              matchId={matchId}
              build={b}
              apply={(fields) => {
                if (fields.seconds) clock(runTime(fields.seconds));
                patch(fields);
              }}
            />
          )}
          {guide ? (
            <div className="cb-message">
              This guide combines multiple runs. Save it as a reference link.
              Only individual runs can influence Coach.
            </div>
          ) : (
            <details className="cb-paste">
              <summary>
                <FileText size={16} />
                Paste report text <ChevronDown size={15} />
              </summary>
              <p>
                Copy text from a report or use the labels below. Recognized
                fields replace existing values. Only reviewed details are saved.
              </p>
              <textarea
                rows={5}
                value={report}
                aria-label="Report text"
                placeholder={
                  "Hero: Hoodwink\nDifficulty: 5\nItems: Daedalus, Power Treads\nSouvenirs: Seed Repeater\nDamage: 1,638,455\nBoss damage: 255,113\nFinal boss damage: 212,291\nItem Base Stats on: Daedalus\nRun time: 41:15"
                }
                onChange={(e) => {
                  type(e.currentTarget.value);
                  note("");
                }}
              />
              <div className="cb-paste-apply">
                <button
                  type="button"
                  onClick={extract}
                  className="cb-add"
                  disabled={!report.trim()}
                >
                  Read report
                </button>
                <span role="status">{notice}</span>
              </div>
            </details>
          )}
          <div className="cb-hero-fields">
            <label>
              Hero
              <select
                aria-label="Hero"
                value={b.hero}
                onChange={(e) => patch({ hero: e.currentTarget.value })}
              >
                <option value="">Choose hero</option>
                {heroes.map((e) => (
                  <option key={e.name}>{e.name}</option>
                ))}
              </select>
            </label>
            <label>
              Difficulty
              <input
                type="number"
                min="1"
                max="99"
                value={b.difficulty ?? ""}
                placeholder="1–99"
                onChange={(e) =>
                  patch({
                    difficulty: e.currentTarget.value
                      ? e.currentTarget.valueAsNumber
                      : null,
                  })
                }
              />
            </label>
            <label>
              Title <small>optional</small>
              <input
                value={b.title}
                maxLength={100}
                placeholder={b.hero ? b.hero + " build" : host(b)}
                onChange={(e) => patch({ title: e.currentTarget.value })}
              />
            </label>
          </div>
          <Choose
            kind="souvenir"
            hero={b.hero}
            names={b.souvenirs}
            change={(souvenirs) => patch({ souvenirs })}
          />
          <Choose
            kind="item"
            hero={b.hero}
            names={b.items}
            change={(items) => patch({ items })}
          />
          {b.items.length > 0 && (
            <div className="cb-sockets">
              <b>
                Item Base Stats{" "}
                <small>Mark items with this socket bonus.</small>
              </b>
              <div>
                {b.items.map((n) => (
                  <label key={n}>
                    <input
                      type="checkbox"
                      checked={b.statsOn.includes(n)}
                      onChange={(e) =>
                        patch({
                          statsOn: e.currentTarget.checked
                            ? [...b.statsOn, n]
                            : b.statsOn.filter((m) => m !== n),
                        })
                      }
                    />
                    {n}
                  </label>
                ))}
              </div>
            </div>
          )}
          {!guide && (
            <div className="cb-metrics">
              {stats.map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    type="number"
                    placeholder="—"
                    min="0"
                    max="9999999999"
                    value={b[k] ?? ""}
                    onChange={(e) =>
                      patch({
                        [k]: e.currentTarget.value
                          ? e.currentTarget.valueAsNumber
                          : null,
                      })
                    }
                  />
                </label>
              ))}
              <label>
                Run time
                <input
                  type="text"
                  placeholder="mm:ss"
                  maxLength={7}
                  value={time}
                  onChange={(e) => {
                    clock(e.currentTarget.value);
                    fail("");
                  }}
                />
              </label>
            </div>
          )}
          <label className="cb-notes">
            Notes <small>optional</small>
            <textarea
              rows={2}
              value={b.notes}
              maxLength={600}
              onChange={(e) => patch({ notes: e.currentTarget.value })}
              placeholder="Role, augments, encounter details…"
            />
          </label>
        </fieldset>
        <footer>
          {error && (
            <div className="cb-err" role="alert">
              {error}
            </div>
          )}
          <div className="cb-between">
            {guide ? (
              <small>Aggregate guide · Reference only</small>
            ) : complete ? (
              <Switch
                label="Use in coach"
                on={use}
                change={() => enable(!use)}
                disabled={busy}
              />
            ) : (
              <small>
                Save a link now or add a hero, difficulty, souvenir and item to
                use it in Coach.
              </small>
            )}
            <div className="cb-actions">
              <button type="button" onClick={cancel} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="primary" disabled={busy}>
                {busy
                  ? "Saving…"
                  : review.existing
                    ? "Save changes"
                    : complete
                      ? "Save build"
                      : "Save link"}
              </button>
            </div>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

function Row({
  b,
  busy,
  edit,
  change,
  remove,
  openSource,
}: {
  b: Build;
  busy: boolean;
  edit: () => void;
  change: () => void;
  remove: () => void;
  openSource: Props["openSource"];
}) {
  const { find, inspect } = useLibrary();
  const guide = isGuide(b.url);
  const complete = !guide && isComplete(b);
  const isEnabled = complete && b.enabled;
  const groups = [
    ["souvenir", "Souvenirs", b.souvenirs],
    ["item", "Equipment", b.items],
  ] as const;
  return (
    <article className="cb-row" aria-label={heading(b)} data-active={isEnabled}>
      <header>
        {b.hero ? (
          <Art entry={find("hero", b.hero)} lazy className="cb-portrait" />
        ) : (
          <div className="cb-portrait">
            <Bookmark />
          </div>
        )}
        <div>
          <span className="cb-type">
            {[
              b.hero,
              b.difficulty ? difficultyLabel(b.difficulty) : "",
              runTime(b.seconds),
            ]
              .filter(Boolean)
              .join("  ·  ") || "Saved link"}
          </span>
          <h2>{heading(b)}</h2>
          {sample(b) ? (
            <small>Bundled example</small>
          ) : (
            <small className="cb-address" title={b.url}>
              {b.url.slice(8)}
            </small>
          )}
        </div>
      </header>
      {(complete || stats.some(([k]) => b[k] != null)) && (
        <dl>
          {stats.map(([k, label]) => (
            <div key={k}>
              <dt>{label}</dt>
              <dd>{amount(b[k])}</dd>
            </div>
          ))}
        </dl>
      )}
      {groups.map(
        ([kind, label, names]) =>
          names.length > 0 && (
            <div className={"cb-icons cb-" + kind} key={kind}>
              <small>{label}</small>
              <div>
                {names.map((n) => {
                  const e = find(kind, n);
                  const hasStats = kind === "item" && b.statsOn.includes(n);
                  return (
                    <button
                      key={n}
                      type="button"
                      title={n + (hasStats ? " · Item Base Stats" : "")}
                      aria-label={"Inspect " + n}
                      disabled={!e}
                      onClick={() => e && inspect(e)}
                    >
                      <Art entry={e} lazy />
                      {kind === "souvenir" && names.length <= 2 && n}
                      {hasStats && <Gem size={15} />}
                    </button>
                  );
                })}
              </div>
            </div>
          ),
      )}
      {!!b.statsOn.length && (
        <small className="cb-stats-on">
          <Gem size={14} />
          Item Base Stats on {b.statsOn.join(", ")}
        </small>
      )}
      {b.notes && (
        <details className="cb-more">
          <summary>
            Notes
            <ChevronDown size={14} />
          </summary>
          <p>{b.notes}</p>
        </details>
      )}
      {!complete && (
        <p>
          {guide
            ? "This guide summarizes multiple runs and stays out of Coach."
            : "Add the missing details to use this link in Coach."}
        </p>
      )}
      <footer className="cb-between">
        {complete ? (
          <Switch
            on={isEnabled}
            label="Use in coach"
            change={change}
            disabled={busy}
          />
        ) : (
          <span className="cb-link-only">
            <Bookmark size={14} />
            {guide ? "Hero guide" : "Link only"}
          </span>
        )}
        <div className="cb-actions">
          <Open openSource={openSource} url={b.url} label="Source" />
          <button type="button" disabled={busy} onClick={edit}>
            <Pencil size={14} />
            Edit
          </button>
          <button
            type="button"
            className="cb-delete"
            title="Remove"
            aria-label={"Remove " + heading(b)}
            disabled={busy}
            onClick={remove}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </footer>
    </article>
  );
}

export default function Community({
  builds,
  book,
  save,
  openSource,
  error,
  wins,
}: Props) {
  const { entries } = useLibrary();
  const [url, link] = useState("");
  const [busy, saving] = useState(false);
  const [message, fail] = useState("");
  const [review, show] = useState<Review>();
  const [removed, remember] = useState<{ row: Build; index: number }>();
  const [query, search] = useState("");
  const [filter, status] = useState("all");
  const [sort, order] = useState<"saved" | "damage" | "boss" | "finalBoss">(
    "saved",
  );
  const active = builds.filter((b) => b.enabled && isComplete(b)).length;
  const list = builds.filter((b) => {
    if (
      (filter === "active" && (!isComplete(b) || !b.enabled)) ||
      (filter === "links" && isComplete(b)) ||
      (filter === "off" && (!isComplete(b) || b.enabled))
    )
      return false;
    const words = [
      b.title,
      b.url,
      b.hero,
      ...b.items,
      ...b.souvenirs,
      b.notes,
      difficultyLabel(b.difficulty),
    ]
      .join(" ")
      .toLowerCase();
    return query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every((token) => words.includes(token));
  });
  if (sort !== "saved") list.sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1));
  function reset() {
    search("");
    status("all");
  }
  function add(e: FormEvent) {
    e.preventDefault();
    fail("");
    try {
      const canonical = normalizeLink(url);
      const row = builds.find((b) => b.url === canonical);
      show(
        row
          ? { row, existing: true, duplicate: true }
          : { row: newBuild(canonical, entries), existing: false },
      );
    } catch (err) {
      fail(niceError(err));
    }
  }
  async function persist(next: Build[]) {
    saving(true);
    fail("");
    try {
      await save(next);
    } finally {
      saving(false);
    }
  }
  async function submit(row: Build) {
    const updated = builds.some((b) => b.url === row.url);
    await persist(
      updated
        ? builds.map((b) => (b.url === row.url ? row : b))
        : [row, ...builds],
    );
    if (row.url === removed?.row.url) remember(undefined);
    if (!updated || review?.duplicate) {
      reset();
      link("");
    }
    show(undefined);
  }
  async function action(next: Build[], deleted?: Build) {
    try {
      await persist(next);
      if (deleted) remember({ row: deleted, index: builds.indexOf(deleted) });
    } catch (err) {
      fail(niceError(err));
    }
  }
  async function undo() {
    if (!removed) return;
    const next = builds.slice();
    next.splice(removed.index, 0, removed.row);
    try {
      await persist(next);
      remember(undefined);
      reset();
    } catch (err) {
      fail(niceError(err));
    }
  }
  return (
    <section className="cb">
      <div className="cb-between cb-top">
        <div>
          <span className="eyebrow">Build library</span>
          <h1>Community builds</h1>
        </div>
        <div className="cb-count">
          <BookOpenCheck size={18} />
          {active} of {builds.length} manual builds in Coach
        </div>
      </div>
      <WinsPanel wins={wins} openSource={openSource} />
      {book && <AugmentBrowser book={book} />}
      <p>
        Save a public link locally, then add report text or fill in the details.
        OpenDota and Dotabuff links also support match lookup.
      </p>
      <form className="cb-url" onSubmit={add}>
        <div className="cb-field">
          <Link2 size={19} />
          <input
            aria-label="Build link"
            type="text"
            placeholder="Paste an HTTPS build or match link"
            autoComplete="off"
            value={url}
            onChange={(e) => {
              link(e.currentTarget.value);
              fail("");
            }}
          />
        </div>
        <button className="primary" disabled={!url.trim() || busy || !!error}>
          <Plus size={17} />
          Add build
        </button>
      </form>
      <div className="cb-discover">
        <div>
          <span>Run reports</span>
          <Open
            label="Midway Madness"
            url="https://midwaymadness.org/builds"
            openSource={openSource}
          />
          <Open
            label="dota.sh wins"
            url="https://dota.sh/midway"
            openSource={openSource}
          />
        </div>
        <div>
          <span>Aggregate guides</span>
          <Open
            label="Midway Stats"
            url="https://midwaystats.com/hero/hoodwink"
            openSource={openSource}
          />
          <Open
            label="StatsDota"
            url="https://statsdota.com/en/events/balagan-bezumiya/hoodwink"
            openSource={openSource}
          />
        </div>
      </div>
      {(message || error) && (
        <div className="cb-err" role="alert">
          {message || error}
        </div>
      )}
      {removed && (
        <div className="cb-message cb-between" role="status">
          <span>Removed {heading(removed.row)}</span>
          <div className="cb-actions">
            <button type="button" onClick={undo} disabled={busy}>
              <Undo2 size={15} />
              Undo
            </button>
            <button
              type="button"
              onClick={() => remember(undefined)}
              aria-label="Dismiss"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}
      <div className="cb-filter">
        <div className="cb-field">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search builds"
            placeholder="Search by hero, item or souvenir"
            value={query}
            onChange={(e) => search(e.currentTarget.value)}
          />
        </div>
        <select
          value={filter}
          onChange={(e) => status(e.currentTarget.value)}
          aria-label="Filter builds"
        >
          <option value="all">All builds</option>
          <option value="active">In coach</option>
          <option value="off">Disabled</option>
          <option value="links">Links only</option>
        </select>
        <select
          value={sort}
          onChange={(e) => order(e.currentTarget.value as typeof sort)}
          aria-label="Sort builds"
        >
          <option value="saved">Saved order</option>
          {stats.map(([k, label]) => (
            <option key={k} value={k}>
              {label} ↓
            </option>
          ))}
        </select>
      </div>
      <div className="cb-list">
        {list.map((b) => (
          <Row
            key={b.url}
            b={b}
            busy={busy}
            openSource={openSource}
            edit={() => show({ row: b, existing: true })}
            remove={() =>
              action(
                builds.filter((row) => row !== b),
                b,
              )
            }
            change={() =>
              action(
                builds.map((row) =>
                  row === b ? { ...b, enabled: !b.enabled } : row,
                ),
              )
            }
          />
        ))}
      </div>
      {!list.length ? (
        <div className="cb-empty">
          {builds.length ? (
            <>
              <p>No builds match your search.</p>
              <button className="cb-add" onClick={reset}>
                Clear filters
              </button>
            </>
          ) : (
            <p>Paste your first build link to start a collection.</p>
          )}
        </div>
      ) : (
        <p className="cb-hint">
          Coach looks for patterns across matching heroes, difficulties and
          souvenirs. Damage totals describe individual runs. They don’t
          establish a purchase order or guarantee results.
        </p>
      )}
      {review && (
        <Editor
          review={review}
          busy={busy}
          openSource={openSource}
          save={submit}
          cancel={() => show(undefined)}
        />
      )}
    </section>
  );
}
