import { useId, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  Copy,
  Crosshair,
  Eraser,
  Gem,
  Replace,
  ShoppingBag,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import { Art, type Entry } from "./reference";
import type { Target } from "./targets";
import "./augment-targets.css";

const actions = {
  amplify: { label: "Amplify", Icon: TrendingUp },
  duplicate: { label: "Duplicate", Icon: Copy },
  cleanse: { label: "Cleanse", Icon: Eraser },
  replace: { label: "Replace", Icon: Replace },
};
const states = { ready: "Best fit", check: "Check first", hold: "Hold" };

// A revealed roll takes precedence over offers and conditional plans.
// Keep the engine's order when two recommendations have the same status.
function highlight(targets: Target[]): Target {
  const pending = targets.filter((t) => t.pending);
  const offered = targets.filter((t) => t.available);
  const pool = pending.length ? pending : offered.length ? offered : targets;
  return (
    pool.find((t) => t.state === "ready") ??
    pool.find((t) => t.state === "check") ??
    pool[0]
  );
}

export default function AugmentTargets({
  targets,
  library,
  tool,
}: {
  targets: Target[];
  library: Map<string, Entry>;
  tool?: "cleanse" | "duplicate";
}) {
  const id = useId();
  const [choice, choose] = useState<{
    action: Target["action"];
    offers: string;
  }>();
  if (!targets.length) return null;

  const primary = targets.find((t) => t.action === tool) ?? highlight(targets);
  const offers =
    (tool ?? "") +
    "|" +
    targets
      .filter((t) => t.pending || t.available)
      .map((t) => (t.pending ? "roll-" + t.action : t.action))
      .sort()
      .join();
  const selected =
    (choice?.offers === offers
      ? targets.find((t) => t.action === choice.action)
      : undefined) ?? primary;
  const item = selected.host ? library.get(selected.host) : undefined;
  const replacing = selected.action === "replace" && selected.state === "ready";

  return (
    <details
      className="at-targets"
      aria-label="Augment targets"
      onToggle={(e) => {
        if (!e.currentTarget.open) choose(undefined);
      }}
    >
      <summary>
        <Crosshair size={17} />
        <strong>Augment targets</strong>
        <span className="at-glance" data-state={selected.state}>
          {selected.call}
          {replacing && (
            <b className="at-loss">
              <TriangleAlert size={13} />
              Destroys the old roll
            </b>
          )}
          {selected.effect && <span> {selected.effect}</span>}
        </span>
        <span className="at-check">
          {selected.action === tool
            ? "Verify the item and socket in the tool window."
            : selected.pending
              ? "Check the new roll before placing it."
              : selected.available
                ? "Check your gold and the shop price."
                : "Use this plan if you get the tool or roll."}
        </span>
        <span className="at-source">
          {selected.action === tool ? (
            "Tool window"
          ) : selected.pending ? (
            <>
              <Gem size={13} />
              Revealed roll
            </>
          ) : selected.available ? (
            <>
              <ShoppingBag size={13} />
              Shop offer
            </>
          ) : (
            "If available"
          )}
        </span>
        <ChevronDown className="at-toggle" size={15} />
      </summary>
      <div className="at-body">
        <div
          className="at-options"
          role="group"
          aria-label="Compare augment actions"
        >
          {targets.map((t) => {
            const { Icon, label } = actions[t.action];
            return (
              <button
                key={t.action}
                type="button"
                data-action={t.action}
                data-state={t.state}
                aria-controls={id}
                aria-pressed={t.action === selected.action}
                onClick={() => choose({ action: t.action, offers })}
              >
                <Icon size={16} />
                <span>{label}</span>
                {t.pending ? (
                  <Gem size={13} aria-label="Revealed roll" />
                ) : (
                  t.available && (
                    <ShoppingBag size={13} aria-label="Shop offer" />
                  )
                )}
                <small>{states[t.state]}</small>
              </button>
            );
          })}
        </div>
        <div
          id={id}
          className="at-detail"
          data-state={selected.state}
          data-action={selected.action}
          aria-live="polite"
          aria-atomic="true"
        >
          <div className="at-pick">
            {item && (
              <span className="at-item">
                <Art entry={item} className="item" />
                {selected.slot != null && (
                  <small>Slot {selected.slot + 1}</small>
                )}
              </span>
            )}
            <div>
              <b className="at-call">{selected.call}</b>
              {selected.effect && (
                <span className="at-effect">{selected.effect}</span>
              )}
            </div>
          </div>
          <div className="at-why">
            <p className={replacing ? "at-loss" : undefined}>
              {selected.reason}
            </p>
            {selected.detail && <small>{selected.detail}</small>}
            {selected.alternative && (
              <div className="at-alt">
                <ArrowUpRight size={14} />
                <span>
                  <b>Alternative</b> {selected.alternative}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </details>
  );
}
