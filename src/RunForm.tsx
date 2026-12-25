import { useState } from "react";
import { X } from "lucide-react";
import type { JournalRun as Run } from "./run-journal";
import type { Row } from "./journal";
import { Art, idOf, type Entry } from "./reference";
import { stats } from "./RunRow";

/** Logs a run by hand, or corrects one. */
export default function RunForm({
  editing,
  heroes,
  souvenirs,
  save,
}: {
  editing?: Row;
  heroes: string[];
  souvenirs: Entry[];
  save: (row: Run) => void;
}) {
  const [hero, pick] = useState(editing?.hero ?? heroes[0]);
  const [owned, own] = useState(editing?.souvenirs ?? []);
  const [first, lead] = useState(editing?.opener);
  const pool = souvenirs.filter(
    (e) => !owned.includes(idOf(e)) && (!e.pool || e.pool.includes(hero)),
  );
  const opener =
    first && owned.includes(first)
      ? first
      : owned.length === 1
        ? owned[0]
        : undefined;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // The shops are kept on their own and looked up by match.
        const { key: _, shops: __, ...old } = editing ?? { key: "" };
        const data = Object.fromEntries(new FormData(e.currentTarget));
        delete data.add;
        save({
          ...old,
          ...data,
          hero,
          souvenirs: owned,
          opener,
          source: editing
            ? editing.source.replace(/ · Edited$/, "") + " · Edited"
            : new Date().toLocaleDateString(),
        } as Run);
      }}
    >
      <label>
        Hero
        <select
          value={hero}
          onChange={(e) => pick(e.target.value)}
          disabled={!!editing?.matchId}
        >
          {heroes.map((h) => (
            <option key={h}>{h}</option>
          ))}
        </select>
      </label>
      <label>
        Result
        <select name="outcome" defaultValue={editing?.outcome}>
          {editing?.outcome === "Result unknown" && (
            <option>Result unknown</option>
          )}
          <option>Win</option>
          <option>Loss</option>
        </select>
      </label>
      {Object.entries(stats).map(([k, label]) => (
        <label key={k}>
          {label}
          <input
            type="number"
            name={k}
            defaultValue={editing?.[k as keyof typeof stats]}
            min="0"
            max="999999999999999"
          />
        </label>
      ))}
      <div className="notes run-owned">
        <label>
          Souvenirs
          <select
            name="add"
            value=""
            onChange={(e) => own([...owned, e.target.value])}
          >
            <option value="">Add a souvenir</option>
            {pool.map((e) => (
              <option key={e.key} value={idOf(e)}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        {!!owned.length && (
          <div className="run-chips">
            {owned.map((id) => {
              const e = souvenirs.find((s) => idOf(s) === id);
              return (
                e && (
                  <span
                    key={id}
                    className="run-chip"
                    data-first={id === opener}
                  >
                    <Art entry={e} />
                    <button
                      type="button"
                      aria-pressed={id === opener}
                      aria-label={e.name + " was first"}
                      onClick={() => lead(id)}
                    >
                      <b>{e.name}</b>
                      <small>
                        {id === opener ? "First souvenir" : "Set as first"}
                      </small>
                    </button>
                    <button
                      type="button"
                      aria-label={"Remove " + e.name}
                      onClick={() => own(owned.filter((x) => x !== id))}
                    >
                      <X size={16} />
                    </button>
                  </span>
                )
              );
            })}
          </div>
        )}
      </div>
      <label className="notes">
        Build and team notes
        <input name="notes" defaultValue={editing?.notes} maxLength={2000} />
      </label>
      <button className="primary">
        {editing ? "Save changes" : "Save run"}
      </button>
    </form>
  );
}
