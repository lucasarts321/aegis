import { Check, ListChecks } from "lucide-react";
import type { Journal } from "./journal";
import { Art, useLibrary } from "./reference";

// The whole roster with the heroes already won. Marking is a separate mode, so
// a click normally opens the hero and can never tick one by accident.
export default function HeroWins({
  heroes,
  log,
  marking,
  mark,
}: {
  heroes: string[];
  log: Journal;
  marking: boolean;
  mark: (on: boolean) => void;
}) {
  const { find, inspect } = useLibrary();
  const done = heroes.filter(log.won).length;
  return (
    <section className="hero-wins" id="heroes" aria-label="Heroes completed">
      <header>
        <div>
          <h2>
            Heroes · {done}/{heroes.length} completed
          </h2>
          <p>
            {marking
              ? "Click every hero you’ve already won with. Click again to undo."
              : "Won before Aegis was logging your runs? Mark those heroes here."}
          </p>
        </div>
        <button
          className={"act" + (marking ? " main" : "")}
          onClick={() => mark(!marking)}
        >
          {marking ? <Check size={17} /> : <ListChecks size={17} />}
          {marking ? "Done" : "Mark heroes"}
        </button>
      </header>
      <div className="hero-tiles" data-marking={marking}>
        {heroes.map((name) => {
          const entry = find("hero", name);
          const logged = log.wins.get(name);
          const marked = log.marked.has(name);
          const note = logged
            ? logged + (logged === 1 ? " win" : " wins")
            : marked
              ? "Marked"
              : "";
          return (
            <button
              key={name}
              aria-label={(marking ? "" : "Inspect ") + name}
              aria-description={note || "Not completed"}
              aria-pressed={marking ? log.won(name) : undefined}
              disabled={marking && !!logged}
              title={marking && logged ? "Won in a logged run" : name}
              onClick={() =>
                marking ? log.mark(name, !marked) : entry && inspect(entry)
              }
            >
              <Art entry={entry} lazy tick />
              <span>{name}</span>
              <small>{note}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
