import { eid, roleFor, teamNeed, type RunContext } from "./context.ts";
import { heroPriorities, isInventoryOnly } from "./strategy.ts";
import type { SocketCheck } from "./reward-tools";
import type { Entry } from "./reference";
import type { SocketItem } from "./sockets";
import type { Target } from "./targets";
import type { RescueBoard } from "./rescue-read";

export type RescueInput = {
  hero: string;
  context: RunContext;
  lives?: number;
  gold?: number;
  /** Only active, unique gear can establish a socket target. */
  gear: Entry[];
  socket?: SocketCheck;
  inventory: SocketItem[];
  attribute?: string;
  opener?: Entry;
  targets?: readonly Target[];
  carried?: readonly string[];
  backpack?: readonly Entry[];
};
export type RescueCall = {
  title: string;
  detail: string;
  pick?: string;
  /** The likely choice on a panel that could not be fully confirmed. */
  lean?: string;
};
export type Card = RescueBoard["choices"][number];

export const positive = (n: number | undefined): n is number =>
  n != null && Number.isSafeInteger(n) && n > 0;
const count = (n: number | undefined): n is number => n === 0 || positive(n);
export const fmt = (n: number) => n.toLocaleString("en-US");

export function encounterState(board: RescueBoard, input: RescueInput) {
  const { hero, context, inventory } = input;
  const lives = count(input.lives) ? input.lives : undefined;
  const gold = count(input.gold) ? input.gold : undefined;
  const role =
    context.role && context.role !== "auto" ? context.role : roleFor(hero);
  const need = teamNeed(context);
  const task = need === "balanced" || need === "unknown" ? role : need;
  const frontline = role === "tank" || task === "tank";
  const boss = ["boss", "approach", "final"].includes(context.stage ?? "");
  const priorities = heroPriorities(hero);
  const gear = input.gear.filter(
    (e) => e.kind === "item" && !isInventoryOnly(e),
  );
  const active = (id: string) => gear.filter((e) => eid(e) === id).length === 1;
  const rows = inventory.filter(
    (r) =>
      active(r.host) &&
      Number.isInteger(r.slot) &&
      r.slot >= 0 &&
      r.slot < 6 &&
      count(r.empty) &&
      inventory.filter((t) => t.host === r.host || t.slot === r.slot).length ===
        1,
  );
  const s = input.socket;
  const check =
    s &&
    active(s.host) &&
    count(s.total) &&
    count(s.useful) &&
    s.useful <= s.total
      ? s
      : undefined;
  const space = (id: string) => {
    if (!active(id)) return undefined;
    if (context.fullSockets?.includes(id)) return false;
    const row = rows.find((r) => r.host === id);
    if (row?.empty === 0) return false;
    if (check?.host === id) return check.open;
    return row ? row.empty > 0 : undefined;
  };
  const room = gear.some((e) => space(eid(e)));
  const full = gear.length > 0 && gear.every((e) => space(eid(e)) === false);
  const target = (action: Target["action"]) =>
    input.targets?.find(
      (t) =>
        t.action === action &&
        t.state === "ready" &&
        t.host &&
        t.name &&
        rows.some(
          (r) =>
            r.host === t.host &&
            r.slot === t.slot &&
            r.name === t.name &&
            r.occupied > 0,
        ) &&
        gear.some((e) => eid(e) === t.host && e.name === t.name),
    );
  const card = (key: string) => board.choices.find((c) => c.key === key);
  const pass = (detail: string, title = "Leave"): RescueCall => ({
    title: board.selecting ? "Cancel selection" : title,
    detail,
    pick: board.selecting ? undefined : card("leave")?.name,
  });
  const review: RescueCall = {
    title: "Check " + board.npc + " rewards",
    detail: board.selecting
      ? "Check the selected item and the original terms before committing."
      : "Keep the cards visible so AEGIS can verify the offers and costs.",
  };
  return {
    board,
    input,
    gear,
    rows,
    check,
    space,
    room,
    full,
    target,
    card,
    pass,
    review,
    tentative: !board.reliable,
    gold,
    lives,
    task,
    frontline,
    boss,
    priorities,
  };
}

export type Encounter = ReturnType<typeof encounterState>;
