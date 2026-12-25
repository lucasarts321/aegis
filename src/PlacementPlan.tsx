import { Bookmark, ChevronDown, Gem, TriangleAlert } from "lucide-react";
import { Art, type Entry } from "./reference";
import type { Placement } from "./placement";
import "./placement-plan.css";

const source = {
  revealed: "Revealed roll",
  shop: "If purchased",
  plan: "Planning ahead",
};
const grades: Record<string, string> = {
  green: "common",
  blue: "uncommon",
  purple: "rare",
  yellow: "legendary",
  red: "red center",
  empty: "open",
};
type Props = { plan: Placement; library: Map<string, Entry> };
type Choice = Placement["choices"][number];

function Destination({
  row,
  place,
  plan,
  library,
}: Props & { row: Choice; place: number }) {
  const { reserve } = plan;
  const active = plan.state === "ready" && plan.source !== "plan";
  const reserved =
    reserve && reserve.host === row.host && reserve.slot === row.slot
      ? reserve.index
      : undefined;
  const isOpen = row.colors[row.index] === "empty";
  const label = !place
    ? active
      ? "Best fit"
      : plan.state === "check"
        ? "Inspect first"
        : "Option"
    : place === 1
      ? "Alternative"
      : "Option " + (place + 1);
  return (
    <div
      className="pp-choice"
      data-primary={place === 0}
      data-slot={row.slot}
      data-index={row.index}
    >
      <span className="pp-label">{label}</span>
      <div className="pp-item">
        <Art className="item" entry={library.get(row.host)} />
        <div>
          <b>{row.name}</b>
          <small>Slot {row.slot + 1}</small>
        </div>
      </div>
      <div className="pp-socket">
        <span>
          Socket {row.index + 1}
          {row.index === reserved && (
            <span className="pp-saved"> · Reserved</span>
          )}
        </span>
        <span
          className="pp-strip"
          role="img"
          aria-label={row.colors
            .map(
              (color, i) =>
                "Socket " +
                (i + 1) +
                " " +
                (grades[color] ?? "unknown") +
                (row.redRims.includes(i) ? ", red rim" : "") +
                (reserved === i ? ", save for " + reserve?.tool : ""),
            )
            .join(". ")}
        >
          {row.colors.map((color, i) => (
            <i
              key={i}
              data-fill={color}
              data-rim={row.redRims.includes(i)}
              data-destination={i === row.index && isOpen}
              data-reserved={i === reserved}
              aria-hidden="true"
            >
              {i === row.index && isOpen ? (
                i + 1
              ) : i === reserved ? (
                <Bookmark size={11} />
              ) : null}
            </i>
          ))}
        </span>
      </div>
      <p>
        {place === 0 && plan.reason.startsWith(row.reason)
          ? plan.reason
          : row.reason}
      </p>
    </div>
  );
}

export default function PlacementPlan({ plan, library }: Props) {
  const { choices, reserve, warning } = plan;
  const planning = plan.source === "plan" && !!reserve;
  const tool = reserve?.tool === "Amplifier" ? "an Amplifier" : "a Duplicator";
  const extra = choices.length - 2;
  const destination = (row: Choice, place: number) => (
    <Destination
      key={row.slot}
      row={row}
      place={place}
      plan={plan}
      library={library}
    />
  );
  return (
    <details
      className="pp-plan"
      aria-label="Augment placement"
      key={plan.source === "revealed" ? "revealed/" + plan.effect : plan.source}
      open={plan.source === "revealed"}
      data-state={plan.state}
      data-source={plan.source}
    >
      <summary>
        <Gem size={17} aria-hidden="true" />
        <strong>Augment placement</strong>
        <span className="pp-now" role="status" aria-atomic="true">
          <b className="pp-call">
            {plan.call}
            {planning && !plan.call.includes(reserve.tool) && " for " + tool}
          </b>
          {plan.effect && <span className="pp-effect">{plan.effect}</span>}
          {warning && (
            <span className="pp-warning">
              <TriangleAlert size={14} aria-hidden="true" />
              <span>{warning}</span>
            </span>
          )}
        </span>
        <span className="pp-source">{source[plan.source]}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div className="pp-body">
        {plan.reason &&
          !(choices[0] && plan.reason.startsWith(choices[0].reason)) &&
          plan.reason !== warning &&
          plan.reason !== reserve?.reason && (
            <p className="pp-reason">{plan.reason}</p>
          )}
        {choices.slice(0, 2).map(destination)}
        {extra > 0 && (
          <details className="pp-others">
            <summary>
              Compare {extra} more {extra === 1 ? "item" : "items"}
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            {choices.slice(2).map((row, i) => destination(row, i + 2))}
          </details>
        )}
        {reserve && (
          <div
            className="pp-reserve"
            data-slot={reserve.slot}
            data-index={reserve.index}
          >
            <Bookmark size={15} aria-hidden="true" />
            <Art className="item" entry={library.get(reserve.host)} />
            <span>
              {planning && plan.call.includes(reserve.name) ? (
                <b>
                  Slot {reserve.slot + 1} · socket {reserve.index + 1} ·{" "}
                  {reserve.tool}
                </b>
              ) : (
                <b>
                  Save {reserve.name} · socket {reserve.index + 1} for {tool}
                </b>
              )}
              <span>{reserve.reason}</span>
            </span>
          </div>
        )}
      </div>
    </details>
  );
}
