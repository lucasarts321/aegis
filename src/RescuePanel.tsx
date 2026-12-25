import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BadgeCheck,
  Coins,
  Gift,
  Volume2,
  Gem,
  Sparkles,
  WandSparkles,
  Recycle,
  Shield,
  Ticket,
  Hourglass,
  CircleDollarSign,
  Egg,
  LogOut,
  Dices,
  ArrowLeftRight,
} from "lucide-react";
import type { RescueBoard } from "./rescue-read";
import type { rescueAdvice } from "./rescue-advice";
import "./rescue-panel.css";

const icons = new Map([
  ["Grow Augment", ArrowUpFromLine],
  ["Shrink Augment", ArrowDownToLine],
  ["Take the Gold", Coins],
  ["Random Augment", Gem],
  ["Augment Upgrader", WandSparkles],
  ["2 Augment Cleansers", Sparkles],
]);
const encounterIcons = new Map([
  ["scrap", Recycle],
  ["buy", WandSparkles],
  ["fill", Hourglass],
  ["take_egg", Egg],
  ["turn_in_egg", Egg],
  ["leave", LogOut],
  ["safe", Coins],
  ["random_gold", Dices],
  ["trade_gold", ArrowLeftRight],
  ["gold", Coins],
  ["universal_amplifier", Sparkles],
  ["magic_resistance", Shield],
  ["scroll", Ticket],
]);
export function RescuePanel({
  board,
  advice,
  listen,
}: {
  listen: () => void;
  board: RescueBoard;
  advice: ReturnType<typeof rescueAdvice>;
}) {
  const label = board.selecting
    ? "Choose an item"
    : [
          "Tubby",
          "Pogo",
          "Fortuna",
          "Zappy",
          "Keeno",
          "Splashy",
          "Bashy",
        ].includes(board.npc)
      ? "Rescue reward"
      : board.npc === "Eggmund"
        ? "Quest"
        : "Encounter";
  return (
    <section
      className="mc-rescue"
      aria-label={board.npc + " " + label.toLowerCase()}
    >
      <div className="rescue-head" role="status">
        <Gift size={22} aria-hidden="true" />
        <div>
          <div className="eyebrow">
            {board.npc} · {label}
          </div>
          <h2>{advice.title}</h2>
          <p>{advice.detail}</p>
        </div>
        <button aria-label="Listen" className="rescue-listen" onClick={listen}>
          <Volume2 size={17} /> <span>Listen</span>
        </button>
      </div>
      {board.choices.length > 0 && (
        <ul>
          {board.choices.map((entry, i) => {
            const Icon =
              icons.get(entry.name) ??
              encounterIcons.get(entry.key ?? "") ??
              (entry.price ? CircleDollarSign : Gift);
            const pick = (advice.pick ?? advice.lean) === entry.name;
            const [benefit, ...costs] = entry.effect.split(" / ");
            const downside = costs
              .join(" / ")
              .replace(entry.price == null ? /^$/ : /^[\d,]+ gold(?: · )?/, "");
            return (
              <li key={i} data-picked={pick}>
                <Icon size={19} aria-hidden="true" />
                <div>
                  <b>{entry.name}</b>
                  {entry.price != null && (
                    <strong className="rescue-price">
                      {entry.price.toLocaleString("en-US")} gold
                    </strong>
                  )}
                  {benefit && <span>{benefit}</span>}
                  {downside && <span className="rescue-cost">{downside}</span>}
                </div>
                {pick && (
                  <BadgeCheck
                    size={17}
                    aria-label={
                      advice.pick ? "Suggested reward" : "Likely reward"
                    }
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
