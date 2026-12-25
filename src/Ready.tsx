import { useMemo, type CSSProperties } from "react";
import {
  Check,
  CircleAlert,
  Download,
  Shuffle,
  Smartphone,
  Trophy,
  X,
} from "lucide-react";
import type { Connection } from "./Link";
import type { Update } from "./update";
import type { Row } from "./journal";
import type { Home } from "./companion";
import { Courier, Art, idOf, useLibrary, type Entry } from "./reference";
import { stats } from "./RunRow";
import { recordingText } from "./Setup";
import HeroRender from "./HeroRender";
import DotaFolder from "./DotaFolder";
import colors from "./hero-colors.json";

export type PhoneStatus = {
  text: string;
  tone: "good" | "warn" | "off";
  sharing: boolean;
};
export const percent = (rate: number) => Math.round(rate * 100) + "%";
const shown = 9;

/** Play before a match: who to play next, and whether everything is on. */
export default function Ready({
  connection,
  update,
  phone,
  voice,
  openPhone,
  openRuns,
  pick,
  sample,
  last,
  resume,
  home,
  next,
  choose,
  another,
  run,
}: {
  connection: Connection;
  update: Update;
  phone: PhoneStatus;
  voice: { on: boolean };
  openPhone: () => void;
  openRuns: () => void;
  pick: () => void;
  sample: () => void;
  last?: string;
  resume: () => void;
  /** The suggested hero. Missing while the public results load. */
  home?: Home;
  /** Every hero still to win with, best first. */
  next: Entry[];
  choose: (hero: Entry) => void;
  another: () => void;
  run?: Row;
}) {
  const { entries, inspect } = useLibrary();
  const { feed, watch, setWatch } = connection;
  const { signal } = feed;
  const recording = recordingText(connection);
  const problem: [string, string] | undefined = !feed.auto
    ? [
        "Live sync is paused",
        "Resume it and I’ll follow your next run by myself.",
      ]
    : signal.problem
      ? ["I can’t hear Dota", signal.problem]
      : feed.unconfirmed
        ? [
            "Is this a Midway run?",
            "Dota is sending a match, but I can’t tell which mode it is.",
          ]
        : signal.status === "Recording paused"
          ? [
              "The Dota feed is paused",
              "Resume recording under Dota feed details in Setup.",
            ]
          : signal.status === "Signal stale"
            ? [
                "Waiting for live data",
                "Dota stopped sending updates. I’ll pick the run up when they return.",
              ]
            : !watch
              ? [
                  "Shop reading is paused",
                  "Resume it and I’ll plan every shop for you.",
                ]
              : undefined;
  const waiting = signal.status === "Waiting for Dota";
  const hero = next.find((e) => e.name === home?.hero.name);
  const library = useMemo(
    () => new Map(entries.map((e) => [idOf(e), e])),
    [entries],
  );
  const lastHero = entries.find(
    (e) =>
      e.collection === "midway" && e.kind === "hero" && e.name === run?.hero,
  );
  const items = (run?.gear ?? []).flatMap((id) => library.get(id) ?? []);
  const left = home ? home.total - home.done : 0;
  return (
    <section className="home">
      {problem && (
        <div className="home-alert" role="status">
          <CircleAlert size={22} aria-hidden="true" />
          <div>
            <strong>{problem[0]}</strong>
            <p>{problem[1]}</p>
          </div>
          {!feed.auto ? (
            <button className="act main" onClick={feed.resume}>
              Resume live sync
            </button>
          ) : (
            !signal.problem &&
            !feed.unconfirmed &&
            !watch && (
              <button className="act main" onClick={() => setWatch(true)}>
                Resume shop reading
              </button>
            )
          )}
        </div>
      )}
      {!problem && <DotaFolder />}
      {update.ready && !problem && (
        <div className="home-alert" data-tone="good" role="status">
          <Download size={22} aria-hidden="true" />
          <div>
            <strong>Aegis {update.ready} is ready</strong>
            <p>
              {update.error ||
                "It takes a few seconds and keeps your runs and heroes."}
            </p>
          </div>
          <button
            className="act main"
            disabled={update.busy}
            onClick={update.install}
          >
            {update.busy ? "Updating…" : "Update now"}
          </button>
        </div>
      )}
      <article
        className="next-hero"
        aria-busy={!home}
        style={
          hero &&
          ({
            "--glow": (colors as Record<string, string>)[hero.key],
          } as CSSProperties)
        }
      >
        {home && hero && (
          <>
            <HeroRender key={hero.key} hero={hero} />
            <div className="next-top" key={"about-" + hero.key}>
              <div>
                <p className="next-label">
                  {left
                    ? "Next hero for Baby Roshan"
                    : "A strong hero for your next run"}
                </p>
                <h1>{hero.name}</h1>
                <p className="next-why">{home.why}</p>
                <div className="acts">
                  <button className="act main" onClick={() => inspect(hero)}>
                    See the build
                  </button>
                  {next.length > 1 && (
                    <button className="act" onClick={another}>
                      <Shuffle size={17} aria-hidden="true" />
                      Another hero
                    </button>
                  )}
                </div>
              </div>
            </div>
            {!!home.souvenirs.length && (
              <div className="next-first">
                <h2>First souvenir to look for</h2>
                <ol>
                  {home.souvenirs.map((s) => {
                    const entry = entries.find(
                      (e) => e.kind === "souvenir" && e.name === s.name,
                    );
                    return (
                      <li key={s.name}>
                        <Art entry={entry} />
                        <div>
                          <b>{s.name}</b>
                          <span>{percent(s.rate)} won</span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </>
        )}
      </article>
      {home && (
        <section
          className="home-courier"
          aria-label="Baby Roshan courier"
          data-done={left <= 0}
        >
          <div className="home-count">
            <p>
              <strong>
                {home.done}/{home.total}
              </strong>
              {left > 0 ? "heroes completed" : "Baby Roshan is yours!"}
            </p>
            <Courier alt="Baby Roshan courier" />
          </div>
          <progress
            max={home.total}
            value={home.done}
            aria-label="Heroes completed"
          />
          <div>
            <h2>
              {left > 0 ? "Best heroes you still need" : "Strongest heroes"}
            </h2>
            <div className="home-heroes">
              {next.slice(0, shown).map((e) => (
                <button
                  key={e.key}
                  title={e.name}
                  aria-label={"Show " + e.name}
                  aria-pressed={e === hero}
                  onClick={() => choose(e)}
                >
                  <Art entry={e} />
                </button>
              ))}
              {next.length > shown && (
                <button
                  className="more"
                  aria-label={
                    "See all heroes, " + (next.length - shown) + " more to win"
                  }
                  onClick={pick}
                >
                  +{next.length - shown}
                </button>
              )}
            </div>
          </div>
        </section>
      )}
      {run && (
        <section className="home-last" aria-label="Last run">
          <Art entry={lastHero} className="home-last-art" />
          <p>
            <small>Last run</small>
            <b>{run.hero}</b>
          </p>
          <strong className="run-result" data-result={run.outcome}>
            {run.outcome === "Win" ? (
              <Trophy size={15} />
            ) : run.outcome === "Loss" ? (
              <X size={15} />
            ) : null}
            {run.outcome}
          </strong>
          {!!items.length && (
            <div className="home-items">
              {items.slice(0, 6).map((e, i) => (
                <Art key={i} entry={e} />
              ))}
            </div>
          )}
          {(["damage", "boss", "kills"] as const).map(
            (k) =>
              run[k] && (
                <p key={k} className="home-stat">
                  <small>{stats[k]}</small>
                  <b>{Number(run[k]).toLocaleString("en-US")}</b>
                </p>
              ),
          )}
          <button className="act" onClick={openRuns}>
            Open review
          </button>
        </section>
      )}
      <div className="home-status">
        {!problem && (
          <strong role="status">
            Everything’s ready.{" "}
            {waiting ? "Open Dota and start Midway." : "Start Midway in Dota."}
          </strong>
        )}
        <ul aria-label="What is on">
          {feed.auto && !signal.problem && !waiting && (
            <On text="Dota connected" />
          )}
          {watch && <On text="Shop reading" />}
          {recording && watch && <On text="Recording" title={recording} />}
          {phone.tone === "good" && <On text="Phone" title={phone.text} />}
          {voice.on && <On text="Voice" />}
        </ul>
        <div className="acts">
          {phone.tone !== "good" && (
            <button className="act" onClick={openPhone}>
              <Smartphone size={17} aria-hidden="true" />
              {phone.sharing ? "Phone sharing" : "Pair phone"}
            </button>
          )}
        </div>
      </div>
      <p className="home-plan">
        Planning without Dota?
        <button onClick={pick}>Pick a hero</button>
        <button onClick={sample}>Try sample shop</button>
        {last && <button onClick={resume}>Continue planning {last}</button>}
      </p>
    </section>
  );
}
function On({ text, title }: { text: string; title?: string }) {
  return (
    <li title={title}>
      <Check size={16} aria-hidden="true" />
      {text}
    </li>
  );
}
