import { useState, useEffect, useMemo, useRef } from "react";
import { adviceNote, training } from "./training";
import { createRoot } from "react-dom/client";
import Setup from "./Setup";
import { Views } from "./Views";
import { appStatus } from "./status";
import { useConnection } from "./Link";
import { useUpdate } from "./update";
import { useScores } from "./scores";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { QRCodeSVG } from "qrcode.react";
import {
  AudioLines,
  Smartphone,
  QrCode,
  Wifi,
  ShieldCheck,
  RadioTower,
  Swords,
  BookOpen,
  Trophy,
  X,
  Volume2,
  Square,
} from "lucide-react";
import "@fontsource-variable/manrope/index.css";
import "@fontsource/cinzel/latin-600.css";
import { ReferenceProvider, useLibrary, WonContext } from "./reference";
import Library from "./Library";
import WindowButtons from "./TitleBar";
import Celebration from "./Celebration";
import Coach from "./Coach";
import Replay from "./Replay";
import type { Cue } from "./companion";
import WithBuilds from "./WithBuilds";
import { validBook, type Book } from "./intelligence";
import Community from "./CommunityPanel";
import History from "./History";
import Inspector from "./Inspector";
import { useJournal } from "./journal";
import { gaps } from "./run-details";
import "./base.css";
import "./studio.css";
import "./shell.css";
import "./polish.css";

type Place = "play" | "library" | "review" | "setup";
const places = [
  ["play", "Play", Swords],
  ["library", "Library", BookOpen],
  ["review", "Review", Trophy],
] as const;
const deliveryLabels = {
  waiting: "Waiting for phone",
  syncing: "Sending update",
  synced: "Phone synced",
  offline: "Phone offline",
  off: "Sharing stopped",
  unknown: "Checking phone",
} as const;
type Delivery = keyof typeof deliveryLabels;

function useDelivery(link: string) {
  const [delivery, setDelivery] = useState<Delivery>("waiting");
  useEffect(() => {
    setDelivery("waiting");
    if (!link) return;
    let done = false,
      timer: number;
    async function check() {
      const value = await invoke<Delivery>("phone_status").catch(
        () => "unknown" as const,
      );
      if (done) return;
      setDelivery(Object.hasOwn(deliveryLabels, value) ? value : "unknown");
      timer = window.setTimeout(check, 1500);
    }
    void check();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [link]);
  return delivery;
}

function App() {
  return (
    <ReferenceProvider>
      <Shell />
    </ReferenceProvider>
  );
}
function Shell() {
  const { entries, detail, close } = useLibrary();
  const connection = useConnection(entries);
  const scores = useScores(connection, entries);
  const { live: liveNow } = connection.feed;
  const log = useJournal(entries, scores.scores, liveNow?.match);
  const goal = useMemo(() => {
    const heroes = entries.filter(
      (e) => e.kind === "hero" && e.collection === "midway",
    );
    return {
      done: heroes.filter((e) => log.won(e.name)).length,
      total: heroes.length,
    };
  }, [entries, log.won]);
  // Aegis was closed before the scoreboard. It may still be open in Dota.
  const resumed = useRef(false);
  const newest = log.runs[0];
  useEffect(() => {
    if (resumed.current || !connection.watch || liveNow || !newest?.matchId)
      return;
    if (Date.now() - (newest.at ?? 0) > 15 * 60_000) return;
    resumed.current = true;
    if (!scores.looking && gaps(newest).includes("counts"))
      scores.ask(newest.matchId, newest.hero, false);
  }, [connection.watch, newest, !!liveNow]);
  const midwayHeroes = useMemo(
    () => entries.filter((e) => e.kind === "hero" && e.collection === "midway"),
    [entries],
  );
  const [book, setBook] = useState<Book>();
  const [noBook, giveUp] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      // A separately refreshed local aggregate takes precedence. The shipped
      // snapshot keeps the coach available when the file is absent or invalid.
      if (isTauri()) {
        try {
          const update = await invoke<string | null>("augment_snapshot");
          if (update) {
            const data = JSON.parse(update);
            if (validBook(data)) return data;
          }
        } catch {
          /* Failed optional update. Try the packaged copy. */
        }
      }
      const result = await fetch("./intelligence.json", {
        signal: controller.signal,
      });
      if (!result.ok) throw Error("Augment data unavailable");
      const data = await result.json();
      if (!validBook(data)) throw Error("Invalid augment data");
      return data;
    }
    load()
      .then((data) => {
        if (!controller.signal.aborted) setBook(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) giveUp(true);
        if (!controller.signal.aborted)
          alertUser(
            "Augment data unavailable. Standard build advice is still active.",
          );
      });
    return () => controller.abort();
  }, []);
  const [place, go] = useState<Place>("play"),
    [shelf, openShelf] = useState<"reference" | "community">("reference"),
    [review, openReview] = useState<"runs" | "recordings">("runs"),
    [library, openLibrary] = useState({ kind: "hero", hero: "", version: 0 }),
    [modal, show] = useState(""),
    [link, setLink] = useState(""),
    [error, report] = useState(""),
    [cue, publish] = useState<Cue>(),
    [busy, work] = useState(false);
  const delivery = useDelivery(link);
  const dialog = useRef<HTMLDialogElement>(null);
  const [rate, setRate] = useState(Number(localStorage.rate || 1)),
    [auto, setAuto] = useState(localStorage.auto === "true"),
    [talk, setTalk] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]),
    [voice, choose] = useState(localStorage.voice || "");
  const [notice, alertUser] = useState("");
  const update = useUpdate((v) => alertUser("Aegis updated to " + v + "."));
  useEffect(() => {
    let synth = window.speechSynthesis;
    if (!synth) return;
    const refresh = () =>
      setVoices(
        synth
          .getVoices()
          .filter((v) => v.localService && v.lang.startsWith("en")),
      );
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => synth.removeEventListener("voiceschanged", refresh);
  }, []);
  function speak(text: string) {
    const synth = window.speechSynthesis,
      local = voices.find((v) => v.name === voice) || voices[0];
    if (!synth || !local) {
      alertUser("No local English voice found. Check Windows speech settings.");
      return;
    }
    synth.cancel();
    const msg = new SpeechSynthesisUtterance(text);
    msg.voice = local;
    msg.rate = rate;
    msg.onstart = () => setTalk(true);
    msg.onend = () => setTalk(false);
    msg.onerror = (e) => {
      setTalk(false);
      if (!["interrupted", "canceled"].includes(e.error))
        alertUser("Voice playback failed. Try a different local voice.");
    };
    synth.speak(msg);
  }
  useEffect(() => {
    if (!cue) return;
    training.advised(adviceNote(cue));
    if (isTauri())
      invoke("phone_update", { cue }).catch((e) => alertUser(String(e)));
  }, [cue]);
  useEffect(() => {
    if (auto && cue?.speechKey) {
      let t = setTimeout(
        () => speak(cue.title + ". " + cue.detail.split(".")[0]),
        cue.prompt ? 50 : 700,
      );
      return () => clearTimeout(t);
    }
  }, [auto, cue?.speechKey, cue?.prompt]);
  useEffect(() => {
    if (notice) {
      let t = setTimeout(() => alertUser(""), 5000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  async function pair() {
    work(true);
    report("");
    try {
      if (!isTauri()) throw Error("Pairing is available in the Windows app.");
      if (link) {
        await invoke("phone_stop");
        setLink("");
      } else setLink(await invoke<string>("phone_start"));
    } catch (e) {
      report(String(e));
    } finally {
      work(false);
    }
  }
  function open(name: string) {
    show(name);
    report("");
    dialog.current?.showModal();
  }
  function browse(kind: string, hero = "") {
    openLibrary((prev) => ({ kind, hero, version: prev.version + 1 }));
    openShelf("reference");
    visit("library");
  }
  function visit(next: Place) {
    document.querySelector("video")?.pause();
    window.scrollTo(0, 0);
    go(next);
  }
  const { feed, watch } = connection;
  const status = appStatus({
    desktop: isTauri(),
    auto: feed.auto,
    status: feed.signal.status,
    problem: feed.signal.problem,
    unconfirmed: feed.unconfirmed,
    live: !!feed.live,
    ended: !!feed.current?.match && feed.signal.postGame === feed.current.match,
    watch,
    sharing: !!link,
    delivery,
  });
  const phone = {
    sharing: !!link,
    text: !link
      ? "Not paired. See the plan on your iPhone while you play."
      : delivery === "offline"
        ? "Offline. Open the page in Safari or scan the code again."
        : delivery === "synced"
          ? "Synced. Shows the same plan as Play."
          : deliveryLabels[delivery] + ".",
    tone: (!link ? "off" : delivery === "offline" ? "warn" : "good") as
      "off" | "warn" | "good",
  };
  function toggleVoice() {
    if (auto) speechSynthesis?.cancel();
    localStorage.auto = String(!auto);
    setAuto(!auto);
  }
  return (
    <WonContext.Provider value={log.won}>
      <header className="bar" data-tauri-drag-region>
        <div data-tauri-drag-region>
          <div className="brand" data-tauri-drag-region>
            <img src="/aegis.svg" width="39" alt="" data-tauri-drag-region />
            AEGIS
          </div>
          <nav aria-label="Workspace">
            {places.map(([key, name, Icon]) => (
              <button
                key={key}
                aria-current={key === place ? "page" : undefined}
                onClick={() => {
                  // Start from the whole library, not the last hero’s pool.
                  if (key === "library" && place !== key)
                    openLibrary((old) => ({ ...old, kind: "hero", hero: "" }));
                  visit(key);
                }}
              >
                <Icon size={18} />
                {name}
              </button>
            ))}
          </nav>
          <div className="tools" data-tauri-drag-region>
            {talk && (
              <button
                aria-label="Stop speech"
                onClick={() => {
                  speechSynthesis.cancel();
                  setTalk(false);
                }}
              >
                <Square size={15} />
              </button>
            )}
            <button
              className="status-chip"
              data-tone={status.tone}
              aria-label={"Setup, " + status.label}
              aria-current={place === "setup" ? "page" : undefined}
              title="Open Setup"
              onClick={() => visit("setup")}
            >
              <span className="dot" aria-hidden="true" />
              <span role="status">{status.label}</span>
            </button>
            <WindowButtons />
          </div>
        </div>
      </header>
      <Celebration log={log} heroes={midwayHeroes} done={goal.done} />
      <main className={"workspace view-" + place}>
        <WithBuilds>
          {(store) => (
            <>
              <div hidden={place !== "play"}>
                <Coach
                  goal={goal}
                  runs={log.loaded ? log.runs : undefined}
                  bookPending={
                    !log.loaded || (store.wins.enabled && !book && !noBook)
                  }
                  builds={store.coachBuilds}
                  book={store.wins.enabled ? book : undefined}
                  connection={connection}
                  update={update}
                  scores={scores}
                  phone={phone}
                  voice={{ on: auto, toggle: toggleVoice }}
                  openPhone={() => open("Phone dashboard")}
                  openRuns={() => {
                    openReview("runs");
                    visit("review");
                  }}
                  openCommunity={() => {
                    openShelf("community");
                    visit("library");
                  }}
                  speak={speak}
                  publish={publish}
                />
              </div>
              {place === "library" && (
                <>
                  <Views
                    label="Library views"
                    list={[
                      ["reference", "Heroes and items"],
                      ["community", "Community builds"],
                    ]}
                    value={shelf}
                    select={openShelf}
                  />
                  {shelf === "reference" ? (
                    <Library
                      key={library.version}
                      initialKind={library.kind}
                      initialHero={library.hero}
                    />
                  ) : (
                    <Community {...store} book={book} />
                  )}
                </>
              )}
              {place === "review" && (
                <Views
                  label="Review views"
                  list={[
                    ["runs", "Runs"],
                    ["recordings", "Recordings"],
                  ]}
                  value={review}
                  select={(next) => {
                    if (next === "runs")
                      document.querySelector("video")?.pause();
                    openReview(next);
                  }}
                />
              )}
              {place === "review" && review === "runs" && (
                <History scores={scores} log={log} />
              )}
              <div hidden={place !== "review" || review !== "recordings"}>
                <Replay />
              </div>
              {place === "setup" && (
                <Setup
                  connection={connection}
                  update={update}
                  phone={phone}
                  voice={{ on: auto, toggle: toggleVoice }}
                  openPhone={() => open("Phone dashboard")}
                  openVoice={() => open("Voice coach")}
                />
              )}
            </>
          )}
        </WithBuilds>
      </main>
      <dialog ref={dialog} className="settings" aria-labelledby="setting-title">
        <button
          aria-label="Close"
          className="close"
          onClick={() => dialog.current?.close()}
        >
          <X size={18} />
        </button>
        <div className="setting-icon">
          {modal === "Phone dashboard" ? <Smartphone /> : <AudioLines />}
        </div>
        <h2 id="setting-title">{modal}</h2>
        {modal === "Phone dashboard" ? (
          <>
            <p className="intro">
              {link
                ? "Scan with your iPhone camera. Allow local network access if prompted."
                : "See your next pick, item icons, costs and loadout on your iPhone while Dota stays in front."}
            </p>
            {link ? (
              <>
                <div className="code">
                  <QRCodeSVG
                    size={224}
                    value={link}
                    marginSize={4}
                    level="M"
                    title="Private phone pairing link"
                  />
                </div>
                <div
                  className="share-live"
                  role="status"
                  data-delivery={delivery}
                >
                  <RadioTower size={17} />
                  {deliveryLabels[delivery]}
                </div>
                <p>
                  {delivery === "offline"
                    ? "Open the page in Safari on the same Wi-Fi or scan this code again."
                    : delivery === "synced"
                      ? "Your phone received the latest coach update. Closing this panel keeps sharing on."
                      : "Closing this panel keeps the link active. Stop sharing to revoke it."}
                </p>
              </>
            ) : (
              <ol className="pair-steps">
                <li>
                  <Wifi />
                  Connect both devices to the same trusted network.
                </li>
                <li>
                  <QrCode />
                  Start sharing, then scan the code with your camera.
                </li>
              </ol>
            )}
            <div className="pair-privacy">
              <ShieldCheck size={18} />
              <span>
                Read only. Anyone with the link on your network can see the live
                advice and build over unencrypted HTTP.
              </span>
            </div>
            <button
              className={"primary" + (link ? " stop-share" : "")}
              disabled={busy}
              onClick={pair}
            >
              {link ? <Square size={16} /> : <QrCode size={18} />}
              {busy ? "Please wait…" : link ? "Stop sharing" : "Start sharing"}
            </button>
            {error && <p role="alert">{error}</p>}
          </>
        ) : (
          <>
            <p>Use a local English voice to read the recommendation aloud.</p>
            <label>
              Voice
              <select
                value={voice}
                onChange={(e) => choose((localStorage.voice = e.target.value))}
              >
                <option value="">First available voice</option>
                {voices.map((v) => (
                  <option key={v.voiceURI}>{v.name}</option>
                ))}
              </select>
            </label>
            <label>
              Speed · {rate.toFixed(1)}×
              <input
                type="range"
                min=".7"
                max="1.5"
                step=".1"
                value={rate}
                onChange={(e) =>
                  setRate(Number((localStorage.rate = e.target.value)))
                }
              />
            </label>
            <label>
              <input type="checkbox" checked={auto} onChange={toggleVoice} />{" "}
              Speak after shop changes
            </label>
            <button
              className="primary"
              onClick={() => speak(cue?.title || "Your coach is ready.")}
            >
              <Volume2 size={17} /> Test voice
            </button>
          </>
        )}
        {notice && <p role="status">{notice}</p>}
      </dialog>
      {notice && !dialog.current?.open && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {detail && (
        <Inspector
          key={detail.collection + detail.kind + detail.key}
          entry={detail}
          close={close}
          browse={(name) => browse("item", name)}
          book={book}
          log={log}
        />
      )}
    </WonContext.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
