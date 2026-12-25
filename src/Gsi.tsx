import { useEffect, useState, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Art, useLibrary } from "./reference";
import {
  Radio,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Activity,
  Database,
  Coins,
  Clock3,
  Layers,
  ListTree,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
import "./gsi.css";

type State = {
  gold: number | null;
  hero?: { name?: string; level?: number; health?: number };
  map?: { matchid?: number | string; name?: string; customgamename?: string };
  items?: Record<string, { name: string }>;
};
type Frame = { id: number; ms: number; data: State };
type Metrics = {
  received: number;
  written: number;
  duplicates: number;
  rejected: number;
  queue: number;
  commitUs: number;
  dbBytes: number;
  retentionDays: number;
};
type Report = {
  last: number;
  enabled: boolean;
  error: string | null;
  sessions: number[];
  session: number;
  rows: Frame[];
  more: boolean;
  summary: {
    start: number;
    end: number;
    hero: string | null;
    matchId: string | number | null;
    frames: number;
    events: number;
    gaps: number;
    related: number[];
    goldFrames: number;
    inventoryFrames: number;
    legacy: boolean;
    matchConflict: boolean;
  } | null;
  events: {
    ms: number;
    kind: string;
    detail: string;
    confidence: "observed" | "inferred";
  }[];
  live: State | null;
  metrics: Metrics;
};
const fmt = (n?: number | null) => n?.toLocaleString() ?? "—";
const title = (s?: string | null) =>
  s?.replace(/^(npc_dota_hero_|item_(dc_)?)/, "").replaceAll("_", " ") || "—";
const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const date = (t: number) => new Date(t).toLocaleString();
function duration(ms: number) {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
function Hero({ name, level }: { name?: string | null; level?: number }) {
  const { find } = useLibrary();
  const hero = find("hero", name);
  return (
    <span className="gs-hero" title={name || undefined}>
      {hero && <Art entry={hero} className="gs-portrait" />}
      <b>
        {hero?.name || title(name)}
        {level ? " · " + level : ""}
      </b>
    </span>
  );
}
function Inventory({
  items,
  live = false,
}: {
  items: State["items"];
  live?: boolean;
}) {
  const { find, inspect } = useLibrary();
  if (!items) return live ? null : <span>—</span>;
  const slots = Object.entries(items).sort(([a], [b]) =>
    a.localeCompare(b, "en", { numeric: true }),
  );
  return (
    <span className="gs-inventory">
      {!slots.length && (live ? "Empty inventory" : "Empty")}
      {slots.map(([slot, { name }]) => {
        const item = find("item", name);
        const label = item?.name || title(name);
        const tooltip = label + " · " + slot + " · " + name;
        if (!item)
          return (
            <span key={slot} className="gs-unknown" title={tooltip}>
              {label}
            </span>
          );
        return live ? (
          <button
            key={slot}
            title={tooltip}
            aria-label={label}
            onClick={() => inspect(item)}
          >
            <Art entry={item} className="gs-item" />
          </button>
        ) : (
          <span key={slot} title={tooltip} role="img" aria-label={label}>
            <Art entry={item} className="gs-item" lazy />
          </span>
        );
      })}
    </span>
  );
}
function size(n: number) {
  const i = Math.min(3, Math.max(0, Math.floor(Math.log2(n || 1) / 10)));
  return (
    (n / 1024 ** i).toFixed(i ? 1 : 0) + " " + ["B", "KiB", "MiB", "GiB"][i]
  );
}
function Snapshot({ frame: f }: { frame: Frame }) {
  const [open, expand] = useState(false);
  return (
    <details onToggle={(e) => expand(e.currentTarget.open)}>
      <summary className="gs-row">
        <time>{clock.format(f.ms)}</time>
        <Hero name={f.data.hero?.name} level={f.data.hero?.level} />
        <strong>{fmt(f.data.gold)}</strong>
        <Inventory items={f.data.items} />
      </summary>
      {open && <pre>{JSON.stringify(f.data, null, 2)}</pre>}
    </details>
  );
}
export default function Gsi() {
  const [r, set] = useState<Report>(),
    [error, fail] = useState(""),
    [commandError, notify] = useState(""),
    [session, choose] = useState<number | null>(null),
    [pages, turn] = useState<number[]>([]),
    [version, bump] = useState(0),
    [pending, busy] = useState(false),
    [days, pick] = useState(0),
    [raw, showRaw] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!isTauri()) {
      fail("Open the Windows app to receive Dota updates.");
      return;
    }
    let gone = false,
      timer: number;
    async function poll() {
      try {
        const next = await invoke<Report>("gsi_report", {
          selected: session,
          before: pages.at(-1) ?? null,
        });
        if (!gone) {
          set(next);
          fail(next.error || "");
        }
      } catch (e) {
        if (!gone) fail(String(e));
      }
      if (!gone) timer = window.setTimeout(poll, 2000);
    }
    poll();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [session, pages, version]);
  function select(id: number | null) {
    choose(id);
    turn([]);
  }
  async function command(cmd: string, args: Record<string, boolean | number>) {
    busy(true);
    notify("");
    try {
      await invoke(cmd, args);
      if (cmd === "gsi_retention") select(null);
      bump((v) => v + 1);
    } catch (e) {
      notify(String(e));
    } finally {
      busy(false);
    }
  }
  function retention(n: number) {
    if (n === 0) {
      void command("gsi_retention", { days: 0 });
      return;
    }
    pick(n);
    dialog.current?.showModal();
  }
  const active = !!(
    !error &&
    r?.enabled &&
    r.last &&
    Date.now() - r.last < 20000
  );
  const m = r?.metrics,
    s = r?.summary,
    live = active ? r?.live : null;
  const status = error
    ? "Receiver unavailable"
    : !r
      ? "Connecting…"
      : !r.enabled
        ? "Recording paused"
        : active
          ? "Receiving Dota updates"
          : "Waiting for Dota";
  return (
    <section className="gsi">
      <div className="gs-lead">
        <div className="gs-head">
          <div>
            <small className={active ? "gs-on" : ""}>
              <Radio size={17} /> Dota 2 · Game State Integration
            </small>
            <h1 role="status">{status}</h1>
          </div>
          {r && (
            <button
              disabled={pending}
              onClick={() => command("gsi_enable", { enabled: !r.enabled })}
            >
              {r.enabled ? (
                <>
                  <Pause />
                  Pause recording
                </>
              ) : (
                <>
                  <Play />
                  Resume recording
                </>
              )}
            </button>
          )}
        </div>
        {(error || commandError) && <p role="alert">{error || commandError}</p>}
        {live && (
          <div className="gs-live">
            <Hero name={live.hero?.name} />
            <span className="gs-vitals">
              <span>Level {fmt(live.hero?.level)}</span>
              <span>Health {fmt(live.hero?.health)}</span>
              <span>
                <Coins size={15} /> {fmt(live.gold)} gold
              </span>
            </span>
            <Inventory items={live.items} live />
          </div>
        )}
        <p>
          {r?.last ? "Last signal at " + clock.format(r.last) + ". " : ""}
          {r && !r.enabled
            ? "Resume recording or restart Aegis to collect updates."
            : "Keep Aegis open while playing. It records game data from all Dota modes locally, without video."}
        </p>
      </div>
      <div className="gs-grid">
        <article>
          <div className="gs-head">
            <h2>Session timeline</h2>
            {r && r.sessions.length > 0 && (
              <select
                aria-label="Session"
                value={session ?? ""}
                onChange={(e) => select(Number(e.target.value) || null)}
              >
                <option value="">Follow latest session</option>
                {session && !r.sessions.includes(session) && (
                  <option value={session}>{date(session)}</option>
                )}
                {r.sessions.map((t) => (
                  <option key={t} value={t}>
                    {date(t)}
                  </option>
                ))}
              </select>
            )}
          </div>
          {!r || !s ? (
            <div className="gs-empty">
              <Activity size={40} />
              <h3>No snapshots yet</h3>
              <p>
                Launch Dota from Steam. Once it sends data, review the session
                here.
              </p>
            </div>
          ) : (
            <>
              <div className="gs-summary">
                <div className="gs-match">
                  {s.hero ? <Hero name={s.hero} /> : <b>Hero pending</b>} ·{" "}
                  {s.matchConflict
                    ? "Conflicting match IDs"
                    : s.matchId
                      ? "Match " + s.matchId
                      : "Match pending"}
                </div>
                <time>{date(s.start)}</time>
              </div>
              <dl className="gs-stats">
                <div>
                  <dt>Duration</dt>
                  <dd>{duration(s.end - s.start)}</dd>
                </div>
                <div>
                  <dt>Snapshots</dt>
                  <dd>{fmt(s.frames)}</dd>
                </div>
                <div>
                  <dt>Events</dt>
                  <dd>{fmt(s.events)}</dd>
                </div>
                <div>
                  <dt>Signal gaps</dt>
                  <dd className={s.gaps ? "gs-warn" : ""}>{fmt(s.gaps)}</dd>
                </div>
              </dl>
              <p className="gs-coverage">
                {s.legacy ? "Legacy session · " : ""}Snapshot coverage · Gold{" "}
                {fmt(s.goldFrames)} / {fmt(s.frames)} · Inventory{" "}
                {fmt(s.inventoryFrames)} / {fmt(s.frames)}
              </p>
              {s.related
                .filter((id) => id !== r.session)
                .map((id) => (
                  <button
                    key={id}
                    className="gs-related"
                    onClick={() => select(id)}
                  >
                    Related session · {date(id)}
                    <ArrowUpRight />
                  </button>
                ))}
              <div className="gs-switch">
                <button aria-pressed={!raw} onClick={() => showRaw(false)}>
                  <ListTree />
                  Recent events
                </button>
                <button aria-pressed={raw} onClick={() => showRaw(true)}>
                  <Layers />
                  Snapshots
                </button>
              </div>
              {!raw ? (
                <>
                  {r.events.length === 0 ? (
                    <p>No events recorded in this session.</p>
                  ) : (
                    <>
                      <p>
                        Observed values come from Dota. Inferred events are
                        estimates.
                      </p>
                      <ol>
                        {r.events.map((e, i) => (
                          <li key={e.ms + "-" + i}>
                            <time>{clock.format(e.ms)}</time>
                            <div>
                              <b>{title(e.kind)}</b>
                              <div>{e.detail}</div>
                            </div>
                            <span
                              className={
                                e.confidence === "observed"
                                  ? "gs-on"
                                  : "gs-warn"
                              }
                            >
                              {e.confidence}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                </>
              ) : (
                <>
                  <div className="gs-row gs-label">
                    <span>Time</span>
                    <span>Hero</span>
                    <span>Gold</span>
                    <span>Inventory</span>
                  </div>
                  {r.rows.map((f) => (
                    <Snapshot frame={f} key={f.id} />
                  ))}
                  <div className="gs-head gs-pages">
                    <button
                      disabled={!pages.length}
                      onClick={() => turn(pages.slice(0, -1))}
                    >
                      <ChevronLeft />
                      Newer
                    </button>
                    <button
                      disabled={!r.more || !r.rows.length}
                      onClick={() => {
                        choose(r.session);
                        turn([...pages, r.rows.at(-1)!.id]);
                      }}
                    >
                      Older
                      <ChevronRight />
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </article>
        <aside>
          <h2>
            <Activity />
            Recorder health
          </h2>
          <p>Since this launch</p>
          <div className="gs-speed">
            <Clock3 size={19} />
            <b>{m?.written ? (m.commitUs / 1000).toFixed(3) : "—"} ms</b> Last
            commit
          </div>
          <dl className="gs-metrics">
            {(
              [
                ["Received", m?.received],
                ["Written", m?.written],
                ["Duplicates", m?.duplicates],
                ["Rejected", m?.rejected],
                ["Queued", m?.queue],
              ] as const
            ).map(([label, n]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className={label === "Rejected" && n ? "gs-warn" : ""}>
                  {fmt(n)}
                </dd>
              </div>
            ))}
          </dl>
          <h2>
            <Database />
            Local storage
          </h2>
          <div className="gs-head gs-storage">
            <span>Database size</span>
            <b>{m ? size(m.dbBytes) : "—"}</b>
          </div>
          <label>
            Keep telemetry
            <select
              disabled={!m || pending}
              value={m?.retentionDays ?? 0}
              onChange={(e) => retention(Number(e.target.value))}
            >
              {[0, 30, 90, 365].map((n) => (
                <option key={n} value={n}>
                  {n ? n + " days" : "Forever"}
                </option>
              ))}
            </select>
          </label>
          <p className="gs-privacy">
            <ShieldCheck size={17} />
            Earlier v0.2 sessions are always kept.
          </p>
        </aside>
      </div>
      <dialog className="settings" ref={dialog} aria-labelledby="gs-delete">
        <h2 id="gs-delete">Keep {days} days?</h2>
        <p>
          This policy permanently deletes v0.3 telemetry from sessions older
          than {days} days, including snapshots and events. Earlier v0.2 records
          are kept.
        </p>
        <div className="gs-head">
          <button autoFocus onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={() => {
              dialog.current?.close();
              void command("gsi_retention", { days });
            }}
          >
            Apply retention
          </button>
        </div>
      </dialog>
    </section>
  );
}
