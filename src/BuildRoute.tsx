import {
  ArrowLeftRight,
  Backpack,
  Check,
  ChevronDown,
  Coins,
  Gem,
  Hammer,
  Pin as PinIcon,
  PinOff,
  Sparkles,
  Target,
} from "lucide-react";
import { Art, useLibrary } from "./reference";
import type { Goal, Pin, Route } from "./route";
import "./route.css";

const amount = (n: number) => n.toLocaleString("en-US");
const states = {
  equipped: { icon: Check, text: "Equipped" },
  backpack: { icon: Backpack, text: "In backpack" },
  building: { icon: Hammer, text: "In progress" },
  target: { icon: Target, text: "Target" },
};
type Track = (p?: Pin) => void;

function Parts({ names, owned = false }: { names: string[]; owned?: boolean }) {
  const { find } = useLibrary();
  if (!names.length) return null;
  return (
    <div className="mr-parts" data-owned={owned}>
      <span>{owned ? "Have" : "Need"}</span>
      <ul>
        {names.map((name, i) => (
          <li key={name + i}>
            <Art entry={find("item", name)} />
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

function TargetDetails({ goal, total }: { goal: Goal; total: number }) {
  const { find, inspect } = useLibrary();
  const item = find("item", goal.name);
  const { icon: Icon, text } = states[goal.state];
  return (
    <li className="mr-goal" data-stage={goal.state}>
      <div className="mr-target">
        <button
          type="button"
          aria-label={"Inspect target " + goal.name}
          disabled={!item}
          onClick={() => item && inspect(item)}
        >
          <Art entry={item} />
          <b>{goal.name}</b>
        </button>
        <span className="mr-status">
          <Icon size={14} />
          {text}
        </span>
        {!!goal.hits && !!total && (
          <span className="mr-support">
            {goal.hits}/{total} builds
          </span>
        )}
      </div>
      <Parts names={goal.have} owned />
      <Parts names={goal.need} />
      {goal.socket && (
        <p className="mr-socket">
          <Gem size={14} />
          {goal.socket}
        </p>
      )}
      {goal.alternative && (
        <p>
          <ArrowLeftRight size={14} />
          Alternative · {goal.alternative}
        </p>
      )}
    </li>
  );
}

function PinCard({
  pin,
  tracked = false,
  replacing = false,
  track,
}: {
  pin: Pin;
  tracked?: boolean;
  replacing?: boolean;
  track: Track;
}) {
  const { find } = useLibrary();
  const [, kind, key] = pin.id.split("/");
  const entry =
    kind === "upgrade" && key?.startsWith("relic_")
      ? find("souvenir", key.slice(6))
      : (find(kind, key) ??
        find("item", pin.name) ??
        find("ability", pin.name));
  return (
    <div className={tracked ? "mr-tracked" : "mr-pin"}>
      <div className="mr-quote">
        <Art entry={entry} />
        <div>
          <div className="mr-pin-title">
            <PinIcon size={15} />
            <b>
              {tracked ? "Tracked pin" : "Pin in Dota"} · {pin.name}
            </b>
            <span>
              <Coins size={14} />
              {amount(pin.cost)} gold
            </span>
          </div>
          <div className="mr-deficit">
            {pin.shortfall > 0
              ? amount(pin.shortfall) + " short now"
              : pin.afterBuys > 0
                ? "Affordable now"
                : "Within budget"}
            {pin.afterBuys > pin.shortfall && (
              <> · {amount(pin.afterBuys)} short after purchases</>
            )}
          </div>
        </div>
      </div>
      <div className="mr-roll">
        {pin.effect && (
          <p className="mr-effect">
            <Sparkles size={14} />
            {pin.effect}
          </p>
        )}
        <p>
          {pin.parent && (
            <b>
              {tracked ? "Tracked on the " : "Pin the "}
              {pin.parent} card.{" "}
            </b>
          )}
          {tracked
            ? "Check that the card, effect and price still match in Dota."
            : pin.reason}
        </p>
        {!tracked && pin.caution && <p>{pin.caution}</p>}
      </div>
      <button
        type="button"
        className="mr-toggle"
        onClick={() => track(tracked ? undefined : pin)}
        title={
          tracked
            ? "Forget this pin in AEGIS"
            : "Pin the card in Dota, then mark it here to track it across shops."
        }
      >
        {tracked ? <PinOff size={15} /> : <Check size={15} />}
        {tracked
          ? "Clear pin"
          : replacing
            ? "Replace tracked pin"
            : "Mark as pinned"}
      </button>
    </div>
  );
}

export default function BuildRoute({
  route,
  track,
}: {
  route?: Route;
  track: Track;
}) {
  const { find } = useLibrary();
  if (!route) return null;
  const { opener, focus, goals, matches, next, notes, pin, tracked, reserve } =
    route;
  const current = goals.filter((g) => g.state === "equipped").length;
  const showPin =
    pin &&
    !(
      pin.id === tracked?.id &&
      pin.parent === tracked.parent &&
      pin.cost === tracked.cost &&
      pin.effect === tracked.effect
    );
  return (
    <section className="mc-route" aria-label="Build path">
      <details>
        <summary>
          <span className="mr-anchor">
            <Art entry={find("souvenir", opener)} />
            <span>
              <small>Build path</small>
              <b>{opener}</b>
            </span>
          </span>
          <span className="mr-next">{next || focus}</span>
          {goals.length > 0 && (
            <span className="mr-rail">
              {goals.map((g) => {
                const { icon: Icon, text } = states[g.state];
                const label = g.name + " · " + text;
                return (
                  <span
                    className="mr-marker"
                    role="img"
                    key={g.name}
                    title={label}
                    aria-label={label}
                    data-stage={g.state}
                  >
                    <Art entry={find("item", g.name)} />
                    {g.state !== "target" && <Icon size={14} />}
                  </span>
                );
              })}
              <span>
                {current}/{goals.length} equipped
              </span>
            </span>
          )}
          <ChevronDown size={16} />
        </summary>
        <div className="mr-details">
          <div className="mr-context">
            {focus && <b>{focus}</b>}
            <span>
              {matches
                ? matches + " matching " + (matches === 1 ? "build" : "builds")
                : "No matching builds"}
            </span>
          </div>
          {goals.length > 0 && (
            <ul className="mr-goals">
              {goals.map((goal) => (
                <TargetDetails goal={goal} total={matches} key={goal.name} />
              ))}
            </ul>
          )}
          {notes.map((note, i) => (
            <p key={i}>{note}</p>
          ))}
        </div>
      </details>
      {reserve && (
        <div className="mr-reserve">
          <b>
            <Coins size={15} />
            Set aside {amount(reserve.gold)} gold for {reserve.name}
          </b>
          <span>{reserve.reason}</span>
        </div>
      )}
      {showPin && <PinCard pin={pin} replacing={!!tracked} track={track} />}
      {tracked && <PinCard pin={tracked} tracked track={track} />}
    </section>
  );
}
