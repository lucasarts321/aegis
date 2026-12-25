import { useMemo } from "react";
import { Art, type Entry } from "./reference";
import { review, type Board, type Call } from "./run-review";

const where = (call: Call) =>
  [
    "Shop " + call.shop + (call.rerolled ? ", after a reroll" : ""),
    call.stage,
    call.gold.toLocaleString("en-US") + " gold",
  ]
    .filter(Boolean)
    .join(" · ");

/** The shop calls of a finished run worth another look. */
export default function RunReview({
  boards,
  library,
}: {
  boards: Board[];
  library: Map<string, Entry>;
}) {
  const result = useMemo(
    () => review(boards, (id) => library.get(id)?.name),
    [boards, library],
  );
  const line = (label: string, text: string, id?: string) => {
    const entry = id ? library.get(id) : undefined;
    return (
      <div>
        <dt>{label}</dt>
        <dd>
          {entry && <Art entry={entry} />}
          <span>{text}</span>
        </dd>
      </div>
    );
  };
  return (
    <section className="run-review">
      <h3>Shop review</h3>
      <p>
        {result.judged
          ? `${result.followed} of ${result.judged} buys followed the plan. `
          : "No buys could be compared with a plan. "}
        {result.calls.length
          ? "These calls mattered most."
          : result.judged
            ? "No other choice stands out."
            : ""}
      </p>
      {!!result.calls.length && (
        <ol>
          {result.calls.map((call, i) => (
            <li key={i}>
              <small>{where(call)}</small>
              <dl>
                {line("Aegis said", call.advised, call.icons.advised)}
                {line("You did", call.did, call.icons.did)}
                {line("Next time", call.next)}
              </dl>
              {call.why && <p>{call.why}</p>}
            </li>
          ))}
        </ol>
      )}
      <small>
        This compares your buys with the plan on screen, not with the result of
        the run. The plan can be wrong too.
        {!!result.skipped &&
          ` ${result.skipped} ${result.skipped === 1 ? "buy isn’t" : "buys aren’t"} judged, because no plan was up yet or the card wasn’t read.`}
      </small>
    </section>
  );
}
