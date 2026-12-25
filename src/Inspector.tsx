import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, X } from "lucide-react";
import { roleFor } from "./context";
import { roles } from "./RunStrategy";
import { openers, winningItems } from "./hero-facts";
import type { Book } from "./intelligence";
import type { Journal } from "./journal";
import { Art, idOf, useLibrary, type Entry } from "./reference";
import { counts as countKeys, countNames } from "./scoreboard";

const percent = (n: number) => Math.round(n * 100) + "%";
const singular: Record<string, string> = {
  hero: "Hero",
  item: "Item",
  ability: "Ability",
  souvenir: "Souvenir",
  upgrade: "Upgrade",
};

function Status({ hero, log }: { hero: string; log: Journal }) {
  const mine = log.runs.filter((r) => r.hero === hero);
  const logged = log.wins.get(hero) ?? 0;
  const marked = log.marked.has(hero);
  // The best logged number for each count, from any run with this hero.
  const best = countKeys
    .filter((key) => key !== "taken")
    .flatMap((key) => {
      const top = Math.max(0, ...mine.map((r) => Number(r[key]) || 0));
      return top ? [{ key, top }] : [];
    });
  return (
    <div className="hero-status" data-won={log.won(hero)}>
      <div>
        <b>
          {log.won(hero) && <Check size={18} strokeWidth={3} />}
          {log.won(hero) ? "Completed" : "Not completed yet"}
        </b>
        <span>
          {mine.length
            ? mine.length +
              (mine.length === 1 ? " logged run, " : " logged runs, ") +
              logged +
              (logged === 1 ? " win" : " wins")
            : marked
              ? "You marked this one yourself"
              : "No logged runs"}
        </span>
      </div>
      {!!best.length && (
        <dl>
          {best.map(({ key, top }) => (
            <div key={key}>
              <dt>Best {countNames[key].toLowerCase()}</dt>
              <dd>{top.toLocaleString("en-US")}</dd>
            </div>
          ))}
        </dl>
      )}
      {!logged && (
        <button className="act" onClick={() => log.mark(hero, !marked)}>
          {marked ? "Undo" : "I’ve won with this hero"}
        </button>
      )}
    </div>
  );
}

export default function Inspector({
  entry,
  close,
  browse,
  book,
  log,
}: {
  entry: Entry;
  close: () => void;
  browse: (name: string) => void;
  book?: Book;
  log: Journal;
}) {
  const { entries } = useLibrary();
  const [subpage, go] = useState<Entry>();
  const e = subpage ?? entry;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
  }, [e]);
  const hero = e.kind === "hero";
  const midway = hero && e.collection === "midway";
  const own = (kind: string) =>
    hero
      ? entries.filter(
          (a) =>
            a.collection === e.collection &&
            a.kind === kind &&
            (a.hero === e.name ||
              (kind === "ability" && !a.hero && a.category === e.name)),
        )
      : [];
  const facts = midway ? openers(book, e.name) : undefined;
  const souvenir = (name: string) =>
    entries.find(
      (a) =>
        a.collection === "midway" && a.kind === "souvenir" && a.name === name,
    );
  const items = midway
    ? winningItems(e.name).flatMap(
        (key) =>
          entries.find(
            (a) =>
              a.collection === "midway" && a.kind === "item" && a.key === key,
          ) ??
          entries.find((a) => a.kind === "item" && a.key === key) ??
          [],
      )
    : [];
  const links = (label: string, list: Entry[], hint = "") =>
    list.length > 0 && (
      <section>
        <h3>{label}</h3>
        {hint && <p className="hint">{hint}</p>}
        <div className="kit">
          {list.map((a) => (
            <button key={idOf(a)} onClick={() => go(a)} aria-label={a.name}>
              <Art entry={a} />
              <span>{a.name}</span>
            </button>
          ))}
        </div>
      </section>
    );
  return (
    <dialog
      ref={dialog}
      className={"inspector" + (hero ? " hero-card" : "")}
      onClose={close}
      aria-label={e.name}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current.close();
      }}
    >
      <article>
        <header>
          {subpage ? (
            <button onClick={() => go(undefined)}>
              <ChevronLeft size={17} />
              Back to {entry.name}
            </button>
          ) : (
            <span>
              {e.collection === "midway" ? "Midway of Madness" : "Dota 2"} ·{" "}
              {singular[e.kind] ?? e.kind}
            </span>
          )}
          <button
            aria-label="Close details"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </header>
        <div className="intro">
          <Art entry={e} className={e.kind} />
          <div>
            <h2>{e.name}</h2>
            <div className="kind-line">
              {[
                e.hero,
                e.category,
                midway && "Usually " + roles[roleFor(e.name)].toLowerCase(),
              ]
                .filter(
                  (s, i, a): s is string =>
                    !!s && a.indexOf(s) === i && s.toLowerCase() !== e.kind,
                )
                .join(" · ")}
            </div>
            {e.description && <p>{e.description}</p>}
          </div>
        </div>
        {midway && <Status hero={e.name} log={log} />}
        {!!facts?.best.length && (
          <section>
            <h3>Best first souvenirs</h3>
            <p className="hint">
              How often public runs were won with each one. All {e.name} runs:{" "}
              {percent(facts.rate)}.
            </p>
            <ol className="openers">
              {facts.best.map((o) => {
                const art = souvenir(o.name);
                return (
                  <li key={o.name}>
                    <button
                      disabled={!art}
                      aria-label={o.name}
                      aria-description={
                        percent(o.rate) + " of " + o.runs + " runs won"
                      }
                      onClick={() => go(art)}
                    >
                      <Art entry={art} />
                      <span>
                        <b>{o.name}</b>
                        <small>{o.runs.toLocaleString("en-US")} runs</small>
                      </span>
                      <strong>{percent(o.rate)}</strong>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
        {links(
          "Items that show up more in wins",
          items,
          "Finished items from public games. A guide, not a fixed build.",
        )}
        {links("Abilities", own("ability"))}
        {links("Souvenirs only " + e.name + " can get", own("souvenir"))}
        {midway && (
          <button
            className="pool-link"
            onClick={() => {
              dialog.current?.close();
              browse(e.name);
            }}
          >
            See every item and souvenir for {e.name} <ArrowRight size={17} />
          </button>
        )}
      </article>
    </dialog>
  );
}
