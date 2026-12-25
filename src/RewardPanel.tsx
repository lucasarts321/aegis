import { useEffect, useState } from "react";
import { ChevronDown, Dices, X } from "lucide-react";
import { Art, idOf, type Entry } from "./reference";
import { events, adviseEvent, type SocketCheck } from "./reward-tools";
import type { Target } from "./targets";
import "./reward-panel.css";

export const emptySocket = (host = ""): SocketCheck => ({
  host,
  core: "",
  total: 0,
  useful: 0,
  open: false,
  curse: "unknown",
  charge: false,
  upgradable: false,
});
const toolId = (e: Entry) =>
  e.key === "support_all" ? "amplifier" : e.key.replace(/^tool_/, "");
const toolIdFromAction = (action: Target["action"]) =>
  ({
    cleanse: "cleanser",
    amplify: "amplifier",
    duplicate: "duplicator",
    replace: undefined,
  })[action];

export function RewardPanel({
  targets,
  active,
  full,
  tools,
  offers,
  gold,
  checked,
  update,
  remove,
  danger,
}: {
  targets?: Target[];
  active: Entry[];
  full: string[];
  tools: Entry[];
  offers: Entry[];
  gold?: number;
  checked?: SocketCheck;
  update: (s: SocketCheck) => void;
  remove: (index: number) => void;
  danger: boolean;
}) {
  const [which, select] = useState("");
  const [quotes, price] = useState<Record<string, number>>({});
  const event = events.find((e) => e.id === which);
  const c = checked ?? emptySocket();
  const item = active.find((e) => idOf(e) === c.host);
  const filled = full.includes(c.host);
  const set = (change: Partial<SocketCheck>) => update({ ...c, ...change });
  const selectEvent = (id: string) => {
    select(id);
    price({});
  };
  const targeted = targets?.find((t) => toolIdFromAction(t.action) === which);
  const result = targeted
    ? {
        call: targeted.call,
        reason: targeted.reason,
        notes: [targeted.effect, targeted.detail].filter(
          (n): n is string => !!n,
        ),
      }
    : event
      ? adviseEvent(which, {
          socket: item ? (filled ? { ...c, open: false } : c) : undefined,
          hostName: item?.name,
          gold,
          prices: quotes,
          danger,
        })
      : undefined;
  const count = (total: number) =>
    Array.from({ length: total + 1 }, (_, i) => (
      <option value={i} key={i}>
        {i}
      </option>
    ));
  const summary = offers.length
    ? offers.map((e) => e.name).join(" · ")
    : (event?.name ??
      (tools.length ? tools.length + " in reserve" : "Check an item or NPC"));
  return (
    <details className="re-tools">
      <summary>
        <Dices size={18} />
        <strong>Special offers & sockets</strong>
        <span>{summary}</span>
        <ChevronDown size={16} />
      </summary>
      <div className="re-content">
        {!!tools.length && (
          <div className="re-stash">
            <b>In reserve</b>
            {tools.map((e, i) => (
              <span key={i}>
                <button onClick={() => selectEvent(toolId(e))}>{e.name}</button>
                <button
                  title="Remove after use"
                  aria-label={"Remove stored " + e.name}
                  onClick={() => remove(i)}
                >
                  <X size={14} />
                </button>
              </span>
            ))}
            <small>
              After use, update Active bonuses and recheck the item.
            </small>
          </div>
        )}
        <div className="re-top">
          <label>
            Encounter or tool
            <select
              aria-label="Encounter or tool"
              value={which}
              onChange={(e) => selectEvent(e.target.value)}
            >
              <option value="">Check a shop offer</option>
              {events.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.name} · {e.window}
                </option>
              ))}
            </select>
          </label>
          <div>
            {event ? (
              <>
                <strong>{event.window}</strong> {event.description}
              </>
            ) : (
              <>
                Confirm the item’s sockets to price a tool or amplifier. Choose
                an encounter when it appears. The game can offer different
                events each run.
              </>
            )}
          </div>
        </div>
        {event && (
          <div className="re-quotes">
            {event.offers.map((o) =>
              o.paid ? (
                <label key={o.key}>
                  {o.name}
                  <input
                    inputMode="numeric"
                    placeholder="Gold"
                    aria-label={o.name + " price"}
                    value={quotes[o.key] ?? ""}
                    onChange={(e) => {
                      const text = e.target.value;
                      if (!/^\d{0,6}$/.test(text)) return;
                      const next = { ...quotes };
                      if (text) next[o.key] = Number(text);
                      else delete next[o.key];
                      price(next);
                    }}
                  />
                </label>
              ) : (
                <span key={o.key}>{o.name}</span>
              ),
            )}
          </div>
        )}
        <div className="re-fields">
          <label>
            Equipped item
            <select
              aria-label="Equipped item"
              value={c.host}
              onChange={(e) => update(emptySocket(e.target.value))}
            >
              <option value="">
                {active.length ? "Select an item" : "Equip an item first"}
              </option>
              {active.map((e) => (
                <option key={idOf(e)} value={idOf(e)}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          {item && (
            <>
              <label>
                Key augment
                <input
                  aria-label="Key augment"
                  maxLength={90}
                  placeholder="Name and roll"
                  value={c.core}
                  onChange={(e) => set({ core: e.target.value })}
                />
              </label>
              <label>
                Occupied sockets
                <select
                  aria-label="Occupied sockets"
                  value={c.total}
                  onChange={(e) => {
                    const total = Number(e.target.value);
                    set({ total, useful: Math.min(c.useful, total) });
                  }}
                >
                  {count(8)}
                </select>
              </label>
              <label>
                Worth copying
                <select
                  aria-label="Worth copying"
                  value={c.useful}
                  onChange={(e) => set({ useful: Number(e.target.value) })}
                >
                  {count(c.total)}
                </select>
              </label>
              <label>
                Eldritch effect
                <select
                  aria-label="Eldritch effect"
                  value={c.curse}
                  onChange={(e) =>
                    set({ curse: e.target.value as SocketCheck["curse"] })
                  }
                >
                  <option value="unknown">Unconfirmed</option>
                  <option value="none">None</option>
                  <option value="attached">Attached curse</option>
                  <option value="full">Fully Eldritch</option>
                </select>
              </label>
            </>
          )}
        </div>
        {item && (
          <div className="re-flags">
            <label>
              <input
                type="checkbox"
                checked={c.open && !filled}
                disabled={filled}
                onChange={(e) => set({ open: e.target.checked })}
              />
              {filled ? "Marked full" : "Open socket"}
            </label>
            <label>
              <input
                type="checkbox"
                checked={c.upgradable}
                onChange={(e) => set({ upgradable: e.target.checked })}
              />
              Can upgrade key roll
            </label>
            <label>
              <input
                type="checkbox"
                checked={c.charge}
                onChange={(e) => set({ charge: e.target.checked })}
              />
              Can add a charge
            </label>
            <button onClick={() => update(emptySocket())}>Clear check</button>
          </div>
        )}
        {result && (
          <section aria-live="polite">
            <strong>{result.call}</strong> {result.reason}
            {result.notes.map((n, i) => (
              <small key={i}>{n}</small>
            ))}
          </section>
        )}
        {!event && !!offers.length && (
          <small>
            The shop ranking uses your current check. Recheck after changing
            sockets. A stored tool has no effect until you use it.
          </small>
        )}
      </div>
    </details>
  );
}

type Pair = {
  hero: string;
  opener: string;
  round: number;
  name: string;
  choose: number[];
  roll: number[];
};
let pending: Promise<Pair[]> | undefined;
function comparisons() {
  return (pending ??= fetch("./rewards.json")
    .then((r) => r.json())
    .then((d) => (Array.isArray(d?.pairs) ? d.pairs : []))
    .catch(() => []));
}

export function RewardComparison({
  hero,
  opener,
  choices,
}: {
  hero: string;
  opener: string;
  choices: Entry[];
}) {
  const tier = choices.find(
    (e) => e.kind === "upgrade" && e.key.startsWith("random_"),
  );
  const round =
    tier?.key === "random_rare" ? 4 : tier?.key === "random_legendary" ? 9 : 0;
  const [rows, load] = useState<Pair[]>();
  useEffect(() => {
    if (round) void comparisons().then(load);
  }, [round]);
  if (!round || !rows) return null;
  const valid = (a: number[]) =>
    Array.isArray(a) &&
    a.length === 2 &&
    a.every((x) => Number.isSafeInteger(x) && x >= 0);
  const found = choices.flatMap((e) => {
    if (e.kind !== "souvenir") return [];
    const p = rows.find(
      (x) =>
        x.hero === hero &&
        x.opener === opener &&
        x.round === round &&
        x.name === e.name,
    );
    return p && valid(p.choose) && valid(p.roll) ? [{ e, p }] : [];
  });
  if (!found.length) return null;
  const label = (v: number[]) => v[0] + " W · " + v[1] + " L";
  return (
    <details className="re-pairs">
      <summary>
        Similar offers · Round {round}
        <ChevronDown size={15} />
      </summary>
      <small>
        {hero} · {opener} · Puppet King. Wins and round 15 losses when both
        options were offered. Other picks are excluded.
      </small>
      {found.map(({ e, p }) => (
        <div key={e.key}>
          <Art entry={e} />
          <span>
            <b>{e.name}</b>
            {label(p.choose)}
          </span>
          <span>
            <b>{round === 9 ? "Legendary" : "Rare"} roll</b>
            {label(p.roll)}
          </span>
        </div>
      ))}
      <small>
        The third offer and team can vary. Small samples are uncertain. These
        counts cannot predict a win.
      </small>
    </details>
  );
}
