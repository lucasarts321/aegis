import { useState } from "react";
import { ChevronDown, ScanLine } from "lucide-react";
import { Art, type Entry } from "./reference";
import type { SocketItem } from "./sockets";
import ItemMemory, { grades } from "./ItemMemory";
import "./socket-inventory.css";

function dotText(r: SocketItem, i: number) {
  const affix = r.bindings.find((b) => b.index === i);
  return (
    "Socket " +
    (i + 1) +
    " · " +
    grades[r.colors[i]] +
    (r.redRims.includes(i) ? " · red rim" : "") +
    (affix ? " · " + affix.effect + " · " + affix.source : "")
  );
}
export default function SocketInventory({
  rows,
  library,
  enabled,
  onToggle,
  manual,
  clear,
  target,
  inspect,
}: {
  rows: SocketItem[];
  library: Map<string, Entry>;
  enabled: boolean;
  onToggle: (state: boolean) => void;
  manual: boolean;
  clear: () => void;
  target?: string;
  inspect: (row: SocketItem) => void;
}) {
  const [id, choose] = useState("");
  const shown = rows.filter((r) => library.has(r.host));
  const selected =
    shown.find((r) => r.host === id) ??
    shown.find((r) => r.host === target) ??
    shown.find((r) => r.bindings.length || r.memory?.unassigned.length) ??
    shown[0];
  const count = shown.reduce((sum, r) => sum + r.occupied, 0);
  const empty = shown.reduce((sum, r) => sum + r.empty, 0);
  const details = shown.reduce((sum, r) => sum + r.bindings.length, 0);
  const pending = shown.reduce(
    (sum, r) => sum + (r.memory?.unassigned.length ?? 0),
    0,
  );
  return (
    <details className="si-read" aria-label="Socket inventory">
      <summary>
        <ScanLine size={17} />
        <strong>Socket inventory</strong>
        <span>
          {shown.length ? (
            <>
              {shown.length} {shown.length === 1 ? "item" : "items"} · {count}{" "}
              filled · {empty} open · {details + pending} identified
              {!!pending && " · " + pending + " to locate"}
            </>
          ) : (
            "Waiting for your item icons to match the Dota feed"
          )}
        </span>
        <b>
          {!enabled ? "Display only" : manual ? "Manual check" : "Automatic"}
        </b>
        <ChevronDown size={15} />
      </summary>
      <div className="si-inner">
        {shown.length > 0 && (
          <div className="si-items">
            {shown.map((r) => (
              <button
                key={r.host}
                type="button"
                aria-pressed={selected?.host === r.host}
                onClick={() => choose(r.host)}
                aria-label={
                  r.name +
                  " · " +
                  r.occupied +
                  " filled · " +
                  r.empty +
                  " open" +
                  (r.memory?.unassigned.length ? " · Verify positions" : "")
                }
              >
                <Art entry={library.get(r.host)!} className="item" />
                <span>
                  <strong>{r.name}</strong>
                  <span className="si-dots">
                    {r.colors.map((c, i) => (
                      <i
                        key={i}
                        data-fill={c}
                        data-rim={r.redRims.includes(i)}
                        title={dotText(r, i)}
                      />
                    ))}
                    <em>
                      {r.occupied}/{r.colors.length}
                    </em>
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        {selected && (
          <ItemMemory
            key={selected.host}
            row={selected}
            library={library}
            inspect={inspect}
          />
        )}
        <footer>
          <label>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => onToggle(e.target.checked)}
            />
            Use socket reads in Coach
          </label>
          {manual && (
            <button type="button" onClick={clear}>
              Clear manual check
            </button>
          )}
          <span>
            {shown.length
              ? "Only verified equipped items appear. Unread effects stay unknown."
              : "Select your hero in Dota and keep the inventory visible. Hover over equipped items to read effects."}
          </span>
        </footer>
      </div>
    </details>
  );
}
