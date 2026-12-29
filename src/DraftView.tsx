import { useEffect, useRef, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Art, type Entry } from "./reference";
import type { Feed } from "./Link";
import type { Scan } from "./vision";
import type { Home } from "./companion";
import {
  DraftWatch,
  lockedHeroes,
  readDraft,
  rememberLocked,
  type DraftRead,
} from "./draft";
import { training } from "./training";
import HeroRender from "./HeroRender";
import { percent } from "./Ready";
import colors from "./hero-colors.json";

async function pixels(scan: Scan) {
  const img = new Image();
  img.src = scan.preview;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("No canvas.");
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Reads the pick screen from the moment picking starts until the player has
 * a hero. */
export function useDraft(signal: Feed, watch: boolean, heroes: Entry[]) {
  const [read, setRead] = useState<DraftRead>();
  const [locked, setLocked] = useState(lockedHeroes);
  const { session, draft } = signal;
  const picking = !!draft && !draft.picked;
  const roster = useRef(heroes);
  roster.current = heroes;
  useEffect(() => setRead(undefined), [session]);
  useEffect(() => {
    if (!picking || !watch) return;
    const eyes = new DraftWatch(),
      started = performance.now();
    let gone = false,
      found = false,
      shown = "",
      timer: number;
    async function look() {
      try {
        const scan = await invoke<Scan>("scan_dota", { reviewSession: 0 });
        if (gone) return;
        training.scanned(session, scan.captured);
        const frame = readDraft(scan, await pixels(scan), roster.current);
        if (gone) return;
        const next = frame && eyes.step(frame);
        const now = performance.now();
        if (next) {
          found = true;
          const text = JSON.stringify(next);
          if (text !== shown) {
            shown = text;
            setRead(next);
            setLocked(rememberLocked(next));
          }
          training.seen(
            {
              kind: "draft",
              status: "read",
              key: "draft" + next.taken.join(),
              read: next,
            },
            now,
          );
        } else if (!found && now - started > 6000)
          training.seen(
            {
              kind: "draft",
              status: "unread",
              key: "draft",
              reason: "The portraits on the pick screen were not found.",
            },
            now,
          );
      } catch {
        // Dota is behind another window, or a scan is still running.
      }
      if (!gone) timer = window.setTimeout(look, 600);
    }
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
      training.left(performance.now());
    };
  }, [picking, watch, session]);
  return { read, locked };
}

/** Play during hero picking: one hero, two others, and nothing to press. */
export default function Draft({
  home,
  entries,
}: {
  home: Home;
  entries: Entry[];
}) {
  const { draft } = home;
  const find = (name: string) =>
    entries.find(
      (e) => e.collection === "midway" && e.kind === "hero" && e.name === name,
    );
  const hero = find(home.hero.name);
  if (!draft || !hero) return null;
  return (
    <section className="home draft">
      <article
        className="next-hero"
        style={
          {
            "--glow": (colors as Record<string, string>)[hero.key],
          } as CSSProperties
        }
      >
        <HeroRender key={hero.key} hero={hero} />
        <div className="next-top" key={"about-" + hero.key}>
          <div role="status">
            <p className="next-label">{draft.label}</p>
            <h1>{hero.name}</h1>
            <p className="next-why">{home.why}</p>
          </div>
        </div>
        {!!draft.others.length && (
          <div className="next-first">
            <h2>Also good right now</h2>
            <ol>
              {draft.others.map((o) => (
                <li key={o.name}>
                  <Art entry={find(o.name)} />
                  <div>
                    <b>{o.name}</b>
                    <span>{o.note}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
        {!draft.others.length && !!home.souvenirs.length && (
          <div className="next-first">
            <h2>First souvenir to look for</h2>
            <ol>
              {home.souvenirs.map((s) => (
                <li key={s.name}>
                  <Art
                    entry={entries.find(
                      (e) => e.kind === "souvenir" && e.name === s.name,
                    )}
                  />
                  <div>
                    <b>{s.name}</b>
                    <span>{percent(s.rate)} won</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </article>
      <p className="draft-note">{home.note}</p>
    </section>
  );
}
