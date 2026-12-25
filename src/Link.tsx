import { readHud, type HudRead } from "./hud";
import {
  useCallback,
  useState,
  useEffect,
  useMemo,
  useRef,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ScanLine, FileImage, Radio } from "lucide-react";
import { useLibrary, Art, type Entry } from "./reference";
import { decodeSignal, type DecodedSignal, type Signal } from "./live";
import { recognize, type Reading, type Scan } from "./vision";
import { readable, Stability, unreadNote } from "./autofill";
import { BoardMemory } from "./board-memory";
import { looksLikeShop, npcPanel, offersPanel } from "./decisions";
import { training } from "./training";
import { StageWatch, readStage } from "./stage";
import { readSockets, type SocketFrame } from "./sockets";
import { toolPrompt } from "./socket-text";
import type { RescueBoard } from "./rescue-read";
import { suggestEncounter } from "./encounter-guess";
import { unfamiliarEncounter, unfamiliarExit } from "./unfamiliar";
import { RescueWatch } from "./rescue-watch";
import type { Draft } from "./run";
import { specials } from "./context";
import "./link.css";

export type Feed = DecodedSignal & {
  session: number;
  review?: Signal["review"];
  postGame?: string;
  problem?: string;
};
// Only fixed, actionable messages may be relayed to a paired phone.
function receiverProblem(error: string | null) {
  if (!error || error === "Starting GSI.") return;
  if (error.startsWith("Port 41906 is busy"))
    return "Close the other copy of AEGIS on your PC. This one will retry automatically.";
  if (/GSI key|setup key/i.test(error))
    return "Dota isn’t connected to Aegis yet. Check the Dota feed in Setup on your PC. Aegis keeps trying.";
  if (error.startsWith("Cannot open the telemetry database"))
    return "AEGIS is retrying the local database. Open Setup on your PC if this continues.";
  return "Open Setup in AEGIS on your PC. Live advice will resume when data returns.";
}
function completedMatch(data: Signal) {
  const map = data.live?.map;
  if (!/^(?:DOTA_GAMERULES_STATE_)?POST_GAME$/i.test(map?.game_state ?? ""))
    return;
  const id = map?.matchid;
  if (typeof id === "number" && !Number.isSafeInteger(id)) return;
  const match = String(id).replace(/^0+/, "");
  if (/^[1-9]\d*$/.test(match)) return match;
}
const waiting: Feed = {
  session: 0,
  status: "Waiting for Dota",
  active: false,
  unknown: [],
};
type Attachment = { hero: string; session: number; match?: string };
export function useFeed(entries: Entry[]) {
  const [signal, update] = useState<Feed>(waiting);
  const [auto, follow] = useState(true);
  const [confirmed, allow] = useState<number>();
  const [bound, attach] = useState<Attachment>();
  const [revision, reload] = useState(0);
  const reported = useRef("");
  useEffect(() => {
    if (!isTauri() || !entries.length) return;
    let done = false,
      timer: number;
    async function poll() {
      let reading: Feed;
      try {
        const data = await invoke<Signal>("gsi_live");
        reading = {
          ...decodeSignal(data, entries),
          problem: receiverProblem(data.error),
          session: data.session,
          review: data.review,
          postGame: completedMatch(data),
        };
      } catch {
        reading = {
          ...waiting,
          status: "GSI unavailable",
          problem:
            "AEGIS is reconnecting. Open Setup on your PC if this continues.",
        };
      }
      if (done) return;
      if (reading.postGame && reading.postGame !== reported.current) {
        reported.current = reading.postGame;
        window.dispatchEvent(new CustomEvent("aegis:postgame"));
      }
      update((prev) =>
        JSON.stringify(prev) === JSON.stringify(reading) ? prev : reading,
      );
      timer = window.setTimeout(poll, 750);
    }
    void poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [entries]);
  const trusted =
    signal.midway === true ||
    (signal.midway === undefined && confirmed === signal.session);
  useEffect(() => {
    if (!auto || !signal.active || !signal.hero || !trusted) return;
    const hero = signal.hero;
    attach((prev) =>
      prev &&
      prev.hero === hero &&
      (signal.session === prev.session ||
        (prev.match && signal.match === prev.match))
        ? !prev.match && signal.match
          ? { ...prev, match: signal.match }
          : prev
        : { hero, session: signal.session, match: signal.match },
    );
  }, [signal, auto, trusted]);
  const current = auto && bound ? bound : undefined;
  const live =
    current &&
    trusted &&
    signal.active &&
    signal.hero === current.hero &&
    (signal.session === current.session ||
      (!!current.match && current.match === signal.match))
      ? signal
      : undefined;
  function pause() {
    follow(false);
    attach(undefined);
    allow(undefined);
  }
  return {
    auto,
    signal,
    unconfirmed: auto && signal.active && signal.midway === undefined && !live,
    current,
    live,
    revision,
    pause,
    resume: () => {
      follow(true);
      reload((n) => n + 1);
    },
    confirm: () => {
      follow(true);
      allow(signal.session);
    },
  };
}
type LinkState = ReturnType<typeof useFeed>;

// The feed and the shop reader outlive any one screen, so Play, Setup and the
// header all work from the same state.
const recordKey = "recordMatches";
export function useConnection(entries: Entry[]) {
  const feed = useFeed(entries);
  // Opening Aegis turns the coach on. Reading stops only while the live sync
  // does, or until the player resumes it. A pause is never remembered.
  const [watch, setWatch] = useState(isTauri);
  useEffect(() => setWatch(isTauri() && feed.auto), [feed.auto]);
  const [recording, setRecording] = useState(
    () => isTauri() && localStorage.getItem(recordKey) === "true",
  );
  useEffect(() => {
    if (isTauri()) invoke("record_matches", { on: recording }).catch(() => {});
  }, [recording]);
  const chooseRecording = useCallback((on: boolean) => {
    setRecording(on);
    try {
      localStorage.setItem(recordKey, String(on));
    } catch {
      // It still works until Aegis closes.
    }
  }, []);
  return { feed, watch, setWatch, recording, chooseRecording };
}
export type Connection = ReturnType<typeof useConnection>;

// Review captures stop tracking offers immediately at POST_GAME. Only a
// transition from the same watched, bound Midway match can start a short
// results recording. Reopening the app or toggling Watch cannot restart it.
function useResultsCapture(
  feed: LinkState,
  watching: boolean,
  entries: Entry[],
) {
  const { signal, current, live } = feed;
  const { session, review } = signal;
  const match =
    watching && current && current.session === session && signal.midway === true
      ? current.match
      : undefined;
  const playing = live?.match === match ? match : undefined;
  const finished =
    match &&
    signal.postGame === match &&
    review?.session === session &&
    review.frames > 0 &&
    (review.state === "Recording" || review.state === "Waiting")
      ? match
      : undefined;
  const prior = useRef<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const previous = prior.current;
    prior.current = playing ? session + ":" + playing : undefined;
    if (!finished || previous !== session + ":" + finished) {
      setSaving(false);
      return;
    }
    let cancelled = false;
    let timer: number;
    const deadline = performance.now() + 12_000;
    setSaving(true);
    const stop = window.setTimeout(() => {
      cancelled = true;
      clearTimeout(timer);
      setSaving(false);
    }, 12_000);
    async function capture() {
      try {
        // Recheck just before each frame. A cleanup packet can arrive
        // between ordinary feed polls. Never pass these scans to the coach.
        const data = await invoke<Signal>("gsi_live");
        if (cancelled) return;
        if (
          performance.now() >= deadline ||
          data.session !== session ||
          data.review?.session !== session ||
          !data.review.frames ||
          !["Recording", "Waiting"].includes(data.review.state) ||
          completedMatch(data) !== finished ||
          decodeSignal(data, entries).midway !== true
        ) {
          setSaving(false);
          return;
        }
        const started = performance.now();
        await invoke("scan_dota", { reviewSession: session });
        if (!cancelled)
          timer = window.setTimeout(
            capture,
            Math.max(0, 1000 - (performance.now() - started)),
          );
      } catch {
        // The last shop scan can still be running, or Dota lost the
        // foreground for a moment. Keep trying until the window closes.
        if (!cancelled) timer = window.setTimeout(capture, 300);
      }
    }
    void capture();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(stop);
    };
  }, [playing, finished, session, entries]);
  return saving;
}

export type ScanUpdate = {
  rescue?: RescueBoard | null;
  tool?: ReturnType<typeof toolPrompt>;
  inventory?: SocketFrame | null;
  hud?: HudRead;
  hint?: Draft["stageHint"] | null;
  reading?: Reading;
  clear?: boolean;
  // Confirmation/review clears the display temporarily. Only an actual
  // departure can forget purchases on a still-visible shop board.
  left?: boolean;
  reviewRound?: Reading["round"];
  /** What to check by eye when only part of the screen could be read. */
  unsure?: string;
  /** The option on an unknown panel that commits nothing. */
  exit?: string;
  automatic: boolean;
};
type Preview = { reading: Reading; preview: string };
export function LinkBar({
  feed,
  watch,
  setWatch,
  hero,
  onScan,
  blocked = false,
  demo = false,
  editing = false,
  extra,
  children,
}: {
  extra?: ReactNode;
  /** Show the tools for entering a shop by hand. */
  editing?: boolean;
  children?: ReactNode;
  feed: LinkState;
  watch: boolean;
  setWatch: (b: boolean) => void;
  hero?: string;
  onScan?: (s: ScanUpdate) => void;
  blocked?: boolean;
  demo?: boolean;
}) {
  const { entries } = useLibrary();
  const previewCatalog = useMemo(
    () => [...entries, ...specials(entries)],
    [entries],
  );
  const { live, signal } = feed;
  const input = useRef<HTMLInputElement>(null);
  const [status, show] = useState("");
  const [pending, review] = useState<Preview>();
  const [fileBusy, readingFile] = useState(false);
  const stability = useRef(new Stability());
  const stages = useRef(new StageWatch());
  const lastMarker = useRef("");
  const lastScan = useRef(0);
  const onResult = useRef(onScan);
  onResult.current = onScan;
  useEffect(() => {
    if (!watch) {
      stages.current.reset();
      lastMarker.current = "";
      onResult.current?.({ hint: null, automatic: true });
    }
  }, [watch]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reviewSession = live?.session ?? 0;
  const gold = useRef<number>(undefined);
  gold.current = live?.gold;
  useEffect(() => {
    if (live && !demo)
      training.has(
        live.session,
        { gold: live.gold, lives: live.lives, gear: live.gear },
        performance.now(),
      );
  }, [live, demo]);
  const watching = watch && !!hero && !demo && !blocked && !fileBusy;
  const savingResults = useResultsCapture(feed, watching, entries);
  const ready =
    watching &&
    !signal.postGame &&
    (!feed.current || !!live) &&
    signal.midway !== false;
  async function analyze(scan: Scan) {
    const reading = recognize(scan, entries, hero ?? "");
    if (reading.round !== "shop") return reading;
    const { withComponents } = await import("./components");
    return withComponents(scan, reading, entries, hero ?? "");
  }
  useEffect(() => {
    if (!ready) {
      if (signal.postGame) review(undefined);
      if (!watch || !blocked) stability.current.reset();
      else stability.current.interrupt();
      onResult.current?.({
        rescue: null,
        // Stopping manually freezes the last verified offers so a new
        // screenshot can be reviewed before replacing them.
        clear: watch && !blocked && !fileBusy,
        automatic: true,
        left: !watch,
      });
      onResult.current?.({ inventory: null, automatic: true });
      return;
    }
    let cancelled = false,
      timer: number;
    const gate = stability.current;
    const rescues = new RescueWatch();
    const memory = new BoardMemory();
    // For the training log: since when the cards have not settled, and how
    // many frames in a row look like a shop that nothing recognized.
    let unsettled = 0,
      strange = 0;
    let nextShop = 0;
    // One bad frame is usually a panel fading in or out.
    let doubts = 0,
      partial = false;
    let unknownAt = -Infinity,
      unknownVisible = false;
    function clearUnknown() {
      if (unknownVisible) onResult.current?.({ clear: true, automatic: true });
      unknownAt = -Infinity;
      unknownVisible = false;
    }
    let previousPrompt: ReturnType<typeof toolPrompt>;
    let lastPrompt = -Infinity;
    async function read() {
      const started = performance.now();
      let delay = 1350;
      try {
        const scan = await invoke<Scan>("scan_dota", { reviewSession });
        if (cancelled) return;
        training.scanned(reviewSession, scan.captured);
        // These are separate NPC rewards. Never enter them into the shop,
        // own them on sight or wait for the slower shop sampling timer.
        const board = suggestEncounter(scan, entries);
        const unfamiliar = !board && unfamiliarEncounter(scan);
        if (!unfamiliar && Number.isFinite(unknownAt)) clearUnknown();
        const resultRescue = rescues.step(board, started);
        if (resultRescue) training.seen(npcPanel(resultRescue), started);
        else if (resultRescue === null && !board) training.left(started);
        else if (board) training.still();
        if (resultRescue !== undefined) {
          gate.reset();
          nextShop = 0;
          review(undefined);
          onResult.current?.({
            rescue: resultRescue,
            clear: true,
            left: true,
            automatic: true,
          });
          show(
            board
              ? resultRescue
                ? resultRescue.reliable
                  ? "Reward synced"
                  : "Reward partly read"
                : "Checking reward…"
              : "Waiting for offers",
          );
        }
        if (unfamiliar) {
          // Persistent unnamed panels get a review cue, never a purchase.
          // Review mode links that cue to an already-recorded local frame.
          if (started - unknownAt <= 1750 && !unknownVisible) {
            training.seen(
              {
                kind: "unknown",
                status: "unread",
                key: "panel",
                reason: "An event panel that Aegis doesn’t know.",
              },
              started,
            );
            unknownVisible = true;
            gate.reset();
            nextShop = 0;
            review(undefined);
            onResult.current?.({
              clear: true,
              left: true,
              automatic: true,
              reviewRound: "unknown",
              exit: unfamiliarExit(scan),
            });
            show("Check unfamiliar reward");
          }
          unknownAt = started;
          timer = window.setTimeout(
            read,
            Math.max(100, 500 - (performance.now() - started)),
          );
          return;
        }
        // Observe the native HUD twice per second during live play. Shop
        // consensus and stage detection retain their separate sampling clock.
        const sockets = !!live && !!scan.hud;
        if (sockets) {
          const prompt = toolPrompt(scan);
          onResult.current?.({
            hud: readHud(scan, entries, hero ?? ""),
            automatic: true,
          });
          onResult.current?.({
            inventory: readSockets(scan, entries, hero ?? ""),
            tool:
              prompt === previousPrompt && started - lastPrompt <= 1200
                ? prompt
                : undefined,
            automatic: true,
          });
          previousPrompt = prompt;
          lastPrompt = started;
          if (!board && started < nextShop - 60) {
            if (!cancelled)
              timer = window.setTimeout(
                read,
                Math.max(100, 500 - (performance.now() - started)),
              );
            return;
          }
        } else if (live) {
          previousPrompt = undefined;
          onResult.current?.({ inventory: null, automatic: true });
        }
        if (board) {
          timer = window.setTimeout(
            read,
            Math.max(100, 500 - (performance.now() - started)),
          );
          return;
        }
        const [current, marker] = await Promise.all([
          analyze(scan),
          readStage(scan).catch(() => undefined),
        ]);
        if (cancelled) return;
        if (Date.now() - lastScan.current > 150000) stages.current.reset();
        lastScan.current = Date.now();
        const hint = stages.current.step(marker);
        if ((hint?.label ?? "") !== lastMarker.current) {
          lastMarker.current = hint?.label ?? "";
          onResult.current?.({ hint: hint ?? null, automatic: true });
        }
        const result = memory.step(current, started, gold.current);
        const action = gate.step(result);
        if (action !== "confirming" && action !== "updating") unsettled = 0;
        else if (!unsettled) unsettled = started;
        else if (started - unsettled > 6000)
          training.seen(
            offersPanel(
              result,
              "unread",
              "The cards kept changing, so no two frames agreed.",
            ),
            started,
          );
        strange =
          result.round === "unknown" && looksLikeShop(scan.words)
            ? strange + 1
            : 0;
        if (strange > 2)
          training.seen(
            {
              kind: "unknown",
              status: "unread",
              key: "layout",
              reason:
                "This looks like a shop, but its layout was not recognized. " +
                result.warnings.join(" "),
            },
            started,
          );
        doubts = action === "review" ? doubts + 1 : 0;
        nextShop =
          started +
          (action === "confirming" || action === "updating" || doubts === 1
            ? 500
            : 1500);
        switch (action) {
          case "confirming":
            // Keep a partial suggestion up until the full board replaces it.
            if (!partial) onResult.current?.({ clear: true, automatic: true });
            show("Checking a second frame…");
            review(undefined);
            delay = 500;
            break;
          case "updating":
            // The same shop with one small change. Its plan stays up.
            show("Checking a second frame…");
            delay = 500;
            break;
          case "apply":
            partial = false;
            onResult.current?.({ reading: result, automatic: true });
            review(undefined);
            show("Screen synced");
            training.seen(
              result.unread?.length
                ? offersPanel(result, "partial", result.unread.join(" "))
                : offersPanel(result, "read"),
              started,
            );
            break;
          case "review": {
            if (doubts === 1) {
              if (!partial)
                onResult.current?.({ clear: true, automatic: true });
              show("Checking a second frame…");
              break;
            }
            const rest = readable(result);
            partial = !!rest;
            training.seen(
              offersPanel(
                result,
                rest ? "partial" : "unread",
                result.warnings.join(" ") || "Some cards were not certain.",
              ),
              started,
            );
            onResult.current?.(
              rest
                ? {
                    reading: rest,
                    automatic: true,
                    unsure: unreadNote(result, rest),
                  }
                : { clear: true, automatic: true, reviewRound: result.round },
            );
            review({ reading: result, preview: scan.preview });
            show(rest ? "Offers partly read" : "Review offers");
            break;
          }
          case "unchanged":
            training.still();
            show("Watching Dota");
            review(undefined);
            break;
          case "left":
            partial = false;
            training.left(started);
            onResult.current?.({ clear: true, automatic: true, left: true });
            review(undefined);
            show("Waiting for offers");
            break;
          case "waiting":
            show("Waiting for offers");
            break;
        }
        if (sockets) delay = Math.max(100, 500 - (performance.now() - started));
      } catch (e) {
        if (cancelled) return;
        // A failed scan cannot keep a buy instruction on the phone. Keep
        // transaction evidence for the same board when focus returns.
        // Dota in the background is not a failed reading.
        if (!/foreground|already in progress/.test(String(e))) {
          training.scanned(reviewSession, undefined);
          training.seen(
            {
              kind: "unknown",
              status: "unread",
              key: "error",
              reason: String(e),
            },
            started,
          );
        }
        gate.reset();
        clearUnknown();
        rescues.reset();
        review(undefined);
        onResult.current?.({ rescue: null, clear: true, automatic: true });
        previousPrompt = undefined;
        if (!cancelled)
          onResult.current?.({ inventory: null, automatic: true });
        if (!cancelled) show(String(e));
        delay = 2200;
      }
      if (!cancelled) timer = window.setTimeout(read, delay);
    }
    void read();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearUnknown();
      if (rescues.reset())
        onResult.current?.({ rescue: null, automatic: true });
    };
  }, [ready, hero, entries, !!live, reviewSession, signal.postGame]);
  // Watching can be switched from Setup too. Start each time from a clean read.
  const [wasWatching, setWasWatching] = useState(watch);
  if (wasWatching !== watch) {
    setWasWatching(watch);
    review(undefined);
    show("");
  }
  const held = useRef(false);
  function letGo() {
    if (held.current && feed.auto) setWatch(true);
    held.current = false;
  }
  async function importImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !hero) return;
    // Hold the live reader until this picture is dealt with.
    held.current ||= watch;
    setWatch(false);
    readingFile(true);
    review(undefined);
    show("Reading screenshot…");
    try {
      if (file.size > 24 * 1024 * 1024)
        throw Error("Choose a screenshot up to 24 MiB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const scan = await invoke<Scan>("scan_photo", bytes);
      const result = await analyze(scan);
      if (!mounted.current) return;
      if (result.offers.length) {
        review({ reading: result, preview: scan.preview });
        show("Review screenshot");
      } else {
        letGo();
        show(
          "No recognizable Midway offers. Try an uncropped English screenshot.",
        );
      }
    } catch (err) {
      if (mounted.current) {
        letGo();
        show(String(err));
      }
    } finally {
      if (mounted.current) readingFile(false);
    }
  }
  const disabled = !isTauri();
  const hint = demo
    ? "Sample mode"
    : savingResults
      ? "Saving results"
      : signal.postGame && feed.current
        ? "Match ended"
        : watch && !ready
          ? blocked
            ? "Editing offers"
            : ""
          : status;
  return (
    <section className="link-bar" aria-label="Coach sources">
      <div className="link-strip">
        {children}
        <div className="link-tools">
          {hint && !(feed.auto && signal.problem && !ready) && (
            <small role="status">{hint}</small>
          )}
          {feed.unconfirmed && (
            <button className="act main" onClick={feed.confirm}>
              Use this session
            </button>
          )}
          {!!hero && !demo && !disabled && (
            <input
              hidden
              ref={input}
              type="file"
              accept="image/png,image/jpeg"
              onChange={importImage}
              aria-label="Shop screenshot"
            />
          )}
          {editing && !!hero && !demo && !disabled && (
            <button
              className="act"
              onClick={() => input.current?.click()}
              disabled={fileBusy}
              title="Read an English PNG or JPEG on this PC."
            >
              <FileImage size={16} />
              Read a screenshot
            </button>
          )}
          {!!live && !watch && !demo && !fileBusy && (
            <button className="act main" onClick={() => setWatch(true)}>
              <ScanLine size={16} />
              Resume shop reading
            </button>
          )}
          {extra}
        </div>
      </div>
      {feed.auto && signal.problem && (
        <div className="receiver-warning" role="alert">
          <Radio size={17} aria-hidden="true" />
          <span>
            <strong>Game feed unavailable</strong> {signal.problem}
          </span>
        </div>
      )}
      {pending && (
        <div className="link-review">
          <details>
            <summary>Review {pending.reading.round} screen</summary>
            <img src={pending.preview} alt="Captured offer screen" />
          </details>
          <div className="link-review-list">
            {pending.reading.offers.map((o) => (
              <span key={o.id}>
                <Art
                  entry={previewCatalog.find(
                    (e) => e.collection + "/" + e.kind + "/" + e.key === o.id,
                  )}
                />
                {o.name}
                {pending.reading.round === "shop"
                  ? " · " + (o.price ?? "Check price")
                  : ""}
                {o.effect && " · " + o.effect}
              </span>
            ))}
          </div>
          <p>
            {pending.reading.warnings.join(" ") ||
              "Confirm the detected offers before replacing this round."}
          </p>
          {!!pending.reading.other?.length && (
            <p>Outside the ranking · {pending.reading.other.join(" / ")}</p>
          )}
          <div className="link-tools">
            <button
              onClick={() => {
                stability.current.skip(pending.reading);
                if (watch) onScan?.({ clear: true, automatic: true });
                review(undefined);
                letGo();
                show("");
              }}
            >
              Dismiss
            </button>
            <button
              className="link-watch"
              disabled={blocked}
              onClick={() => {
                stability.current.skip(pending.reading);
                onScan?.({ reading: pending.reading, automatic: false });
                review(undefined);
                letGo();
                show("Offers imported");
              }}
            >
              Use offers
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
