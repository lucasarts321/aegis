import { useId, useMemo, useState } from "react";
import { ChevronDown, History, SlidersHorizontal } from "lucide-react";
import { Art, type Entry } from "./reference";
import type { SocketItem } from "./sockets";

export const grades: Record<string, string> = {
  green: "Common",
  blue: "Uncommon",
  purple: "Rare",
  yellow: "Legendary",
  red: "Red center",
  empty: "Empty",
};

function Curse({ value }: { value?: string }) {
  if (value === "full")
    return <b>Fully Eldritch · Cleansing destroys this augment</b>;
  if (value === "attached")
    return <b>Attached penalty · Check before cleansing</b>;
  return null;
}

export default function ItemMemory({
  row,
  library,
  inspect,
}: {
  row: SocketItem;
  library: Map<string, Entry>;
  inspect: (row: SocketItem) => void;
}) {
  const [historyOpen, expand] = useState(false);
  const historyId = useId();
  const { lineage = [], events = [], unassigned = [] } = row.memory ?? {};
  const identified = row.bindings.length + unassigned.length;
  const unread = row.occupied - identified;
  const componentArt = useMemo(() => {
    const items = new Map<string, Entry>();
    if (lineage.length) {
      for (const e of library.values()) {
        if (
          e.kind === "item" &&
          (e.collection === "midway" || !items.has(e.name))
        )
          items.set(e.name, e);
      }
    }
    return items;
  }, [library, lineage.length]);
  // Item-level evidence is distinct from a verified position. Never repeat a
  // possible effect in every matching socket or attach one by list order.
  const ambiguous = new Set(unassigned.flatMap((f) => f.indices));
  return (
    <section
      className="si-memory si-detail"
      data-host={row.host}
      aria-label={row.name + " augment memory"}
    >
      <div className="si-item-main">
        <strong>{row.name}</strong>
        <small>
          Slot {row.slot + 1} ·{" "}
          {row.occupied
            ? `${identified} of ${row.occupied} identified`
            : "All sockets open"}
          {!!unassigned.length && " · " + unassigned.length + " to locate"}
        </small>
        {lineage.length > 0 && (
          <div className="si-lineage">
            <small>Earlier components</small>
            {lineage.map((name, i) => {
              const item = componentArt.get(name);
              return (
                <span key={i}>
                  {item && <Art entry={item} className="item" />}
                  {name}
                </span>
              );
            })}
          </div>
        )}
        <button type="button" onClick={() => inspect(row)}>
          <SlidersHorizontal size={14} aria-hidden="true" /> Check manually
        </button>
      </div>
      <div className="si-rolls">
        <div className="si-effects" role="list" aria-label="Equipped sockets">
          {row.colors.map((color, i) => {
            const binding = row.bindings.find((b) => b.index === i);
            const state =
              color === "empty"
                ? "open"
                : binding
                  ? "known"
                  : ambiguous.has(i)
                    ? "unplaced"
                    : "unknown";
            return (
              <div
                role="listitem"
                key={i}
                data-socket={i + 1}
                data-state={state}
              >
                <span
                  className="si-index"
                  role="img"
                  aria-label={"Socket " + (i + 1)}
                >
                  {i + 1}
                </span>
                <i
                  aria-hidden="true"
                  data-fill={color}
                  data-rim={row.redRims.includes(i)}
                />
                <small>{grades[color]}</small>
                <span className="si-effect">
                  {binding?.effect ??
                    (color === "empty"
                      ? "Open socket"
                      : ambiguous.has(i)
                        ? "Position unconfirmed"
                        : "Unknown effect")}
                  <Curse value={binding?.curse} />
                  {!binding && row.redRims.includes(i) && (
                    <b>Red rim · Penalty unconfirmed</b>
                  )}
                  {!binding && color === "red" && (
                    <b>Check the Eldritch effect before using a tool.</b>
                  )}
                </span>
                <small className="si-source">
                  {binding?.source ?? "HUD + GSI"}
                </small>
              </div>
            );
          })}
        </div>
        {unassigned.map((fact, i) => {
          const sockets = fact.indices.map((n) => n + 1).sort((a, b) => a - b);
          return (
            <div
              className="si-pending"
              key={i}
              data-sockets={sockets.join(",")}
            >
              <strong>
                {sockets.length
                  ? "Check " +
                    (sockets.length === 1 ? "socket " : "sockets ") +
                    sockets.join(" or ")
                  : "Check position"}
              </strong>
              <span>
                {fact.effect}
                <Curse value={fact.curse} />
              </span>
              <small className="si-source">{fact.source}</small>
            </div>
          );
        })}
        {(unread > 0 || unassigned.length > 0) && (
          <p className="si-unknown">
            Hover over {row.name} in Dota to confirm{" "}
            {unassigned.length
              ? unread > 0
                ? "the socket order and missing effects"
                : "the socket order"
              : "the missing effects"}
            .
          </p>
        )}
      </div>
      {events.length > 0 && (
        <div className="si-trail">
          <button
            type="button"
            className="si-history-toggle"
            aria-expanded={historyOpen}
            aria-controls={historyId}
            onClick={() => expand(!historyOpen)}
          >
            <History size={14} aria-hidden="true" />
            Item history
            <small>
              {events.length} {events.length === 1 ? "event" : "events"}
            </small>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          <ol
            className="si-history"
            id={historyId}
            hidden={!historyOpen}
            aria-label={row.name + " history, earliest first"}
          >
            {historyOpen &&
              [...events]
                .sort((a, b) => a.at - b.at)
                .map((event, i) => (
                  <li data-event={event.kind} key={i}>
                    <small>{event.kind}</small>
                    <span>{event.text}</span>
                  </li>
                ))}
          </ol>
        </div>
      )}
    </section>
  );
}
