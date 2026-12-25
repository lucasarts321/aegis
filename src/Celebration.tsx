import { useEffect, useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import { Courier, Art, type Entry } from "./reference";
import type { Journal } from "./journal";

const key = "celebratedHeroes";
function celebrated(): string[] | undefined {
  try {
    const names = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(names) ? names : undefined;
  } catch {
    return undefined;
  }
}
/** A first win with a hero moves the courier bar. Only real runs celebrate. */
export default function Celebration({
  log,
  heroes,
  done,
}: {
  log: Journal;
  heroes: Entry[];
  done: number;
}) {
  const [hero, show] = useState<Entry>();
  const [moved, move] = useState(false);
  useEffect(() => {
    if (!log.loaded || !heroes.length) return;
    const before = celebrated();
    const now = heroes.filter((e) => log.won(e.name)).map((e) => e.name);
    const fresh = before && now.filter((name) => !before.includes(name));
    if (before && !fresh?.length) return;
    try {
      localStorage.setItem(
        key,
        JSON.stringify([...new Set([...(before ?? []), ...now])]),
      );
    } catch {
      return; // It would celebrate the same hero every time.
    }
    const first = fresh?.find((name) => log.wins.has(name));
    if (first) show(heroes.find((e) => e.name === first));
  }, [log.loaded, log.won, log.wins, heroes]);
  useEffect(() => {
    if (!hero) return;
    move(false);
    let timer: number | undefined;
    // Dota is usually in front when a run ends. Wait until Aegis is looked at.
    function play() {
      move(true);
      timer ??= window.setTimeout(() => show(undefined), 9000);
    }
    const soon = window.setTimeout(() => document.hasFocus() && play(), 500);
    window.addEventListener("focus", play);
    return () => {
      clearTimeout(soon);
      clearTimeout(timer);
      window.removeEventListener("focus", play);
    };
  }, [hero]);
  if (!hero) return null;
  const total = heroes.length;
  return (
    <div className="cheer" role="status" data-moved={moved}>
      {moved && (
        <div className="cheer-bits" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => (
            <i key={i} style={{ "--i": i } as CSSProperties} />
          ))}
        </div>
      )}
      <Art entry={hero} className="cheer-hero" />
      <div>
        <b>{hero.name} completed!</b>
        <p>
          {done >= total
            ? "That’s every hero. Baby Roshan is yours!"
            : done + "/" + total + " heroes to Baby Roshan"}
        </p>
        <progress
          max={total}
          value={moved ? done : done - 1}
          aria-label="Heroes completed"
        />
      </div>
      <Courier />
      <button aria-label="Close celebration" onClick={() => show(undefined)}>
        <X size={17} />
      </button>
    </div>
  );
}
