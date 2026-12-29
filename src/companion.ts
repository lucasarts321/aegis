import type { PlanStep, ShopPlan } from "./shop-plan";
import type { Entry } from "./reference";
import type { Choice } from "./rescue-read";

type Icon = Pick<Entry, "name" | "path">;
type PickIcon = Icon & {
  cost?: number;
  effect?: string;
  icon?: string;
  /** Place and facts of a first souvenir, one line each. */
  rank?: number;
  facts?: string[];
};
/** What to save for between shops, at the last price seen. */
export type Goal = { id: string; name: string; path: string; cost: number };
export type Reminder = { name: string; text: string };
/** The plan repeats loose augments. Leave them to the standing reminder. */
export function withoutLoose(missed: string[], reminders: Reminder[]) {
  return reminders.length
    ? missed.filter((line) => !/^(?:\d+ unused|Unused) /.test(line))
    : missed;
}
/** What both screens show before a match. */
export type Home = {
  /** `render` is the large picture on the phone. */
  hero: Icon & { render?: string };
  /** How well the hero does in public runs, in words. */
  why: string;
  souvenirs: (Icon & { rate: number })[];
  done: number;
  total: number;
  last?: { hero: Icon; outcome: string };
  /** What to do now. */
  note: string;
  /** Set while heroes are being picked. */
  draft?: {
    label: string;
    /** The next best heroes. Empty once the player has one. */
    others: (Icon & { note: string })[];
  };
};
/** One step of the shop plan, already ticked off. */
export type BoughtStep = { name: string; path?: string; cost?: number };
export type Cue = {
  title: string;
  detail: string;
  gold: number;
  speechKey?: string;
  prompt?: boolean;
  /** Before a match there is no build to show. */
  view?: { home: Home } | View;
};
export type View = {
  hero: Icon;
  mode: "Live" | "Sample" | "Manual" | "Paused" | "Finished";
  warning?: string;
  stage: string;
  role: string;
  lives?: number;
  hasGold: boolean;
  kind: "shop" | "souvenir" | "save" | "event" | "socket" | "wait" | "paused";
  source: string;
  reason: string;
  picks: PickIcon[];
  remaining?: number;
  notes: string[];
  /** The whole shop in order. */
  plan?: Omit<ShopPlan, "steps"> & {
    steps: (Omit<PlanStep, "entry"> & { path?: string })[];
  };
  /** Steps already bought in this shop, oldest first. */
  bought?: BoughtStep[];
  /** The plan in one line, and its last line in plain words. */
  summary?: { title: string; left: string; bank?: string };
  /** What not to miss, each with a short title. */
  dontMiss?: { title: string; text?: string }[];
  /** What the first souvenir asks the player to build. */
  direction?: { name: string; text: string };
  goal?: Omit<Goal, "id">;
  /** The scoreboard numbers of a finished run. */
  counts?: { label: string; value: string }[];
  /** Loose augments. Shown until each one is placed. */
  reminders?: Reminder[];
  gear: (Icon | null)[];
  options?: PickIcon[];
  souvenirs: Icon[];
};
/** Statuses that need the player’s attention instead of a hero suggestion. */
const attention = [
  "Recording paused",
  "Signal stale",
  "Mode unconfirmed",
  "Game paused",
];
export function homeCue(home: Home): Cue {
  return {
    title: home.hero.name + " is next for Baby Roshan",
    detail: home.note,
    gold: 0,
    view: { home },
  };
}
export function draftCue(home: Home): Cue {
  const picked = !home.draft?.others.length;
  return {
    title: (picked ? "" : "Pick ") + home.hero.name,
    detail: home.why,
    gold: 0,
    ...(picked ? {} : { speechKey: "draft:" + home.hero.name }),
    view: { home },
  };
}
export const canShowHome = (status: string, problem?: string) =>
  !problem && !attention.includes(status);
export function standbyCue(status: string, problem?: string): Cue {
  const message = (title: string, detail: string): Cue => ({
    title,
    detail,
    gold: 0,
  });
  if (problem) return message("Game feed unavailable", problem);
  switch (status) {
    case "GSI unavailable":
    case "Waiting for Dota":
      return message(
        "Waiting for Dota",
        "Open Dota 2 from Steam. AEGIS will follow your Midway run automatically.",
      );
    case "Recording paused":
      return message(status, "Resume recording in Setup on your PC.");
    case "Signal stale":
      return message(
        "Waiting for live data",
        "Dota stopped sending updates. Open Setup on your PC if this continues.",
      );
    case "Mode unconfirmed":
      return message(
        "Confirm Midway",
        "Select Use this session in AEGIS if you’re playing Midway.",
      );
    case "Game paused":
      return message(status, "Advice will resume when the game continues.");
    case "Outside Midway":
      return message(status, "Start a Midway run to see live advice.");
    case "Waiting for gameplay":
      return message(
        "Waiting for gameplay",
        "AEGIS will follow your hero when the round starts.",
      );
    default:
      return message(
        "Waiting for a hero",
        "Start a Midway run, or pick a hero in AEGIS on your PC.",
      );
  }
}
// Never pass catalog URLs, OCR text blocks, session IDs or screenshots to a phone.
export function badge({ name, path }: Entry): Icon {
  return { name, path };
}
export function rewardIcon(
  choice: Choice,
  library: Map<string, Entry>,
): PickIcon {
  const entry = [...library.values()].find(
    (e) =>
      (e.kind === "souvenir" || e.kind === "item" || e.kind === "upgrade") &&
      (e.name === choice.name || (!!choice.to && e.name === choice.to)),
  );
  const icon =
    new Map([
      ["Grow Augment", "ArrowUpFromLine"],
      ["Shrink Augment", "ArrowDownToLine"],
      ["Take the Gold", "Coins"],
      ["gold", "Coins"],
      ["trade_gold", "Coins"],
      ["random_gold", "Dices"],
      ["magic_resistance", "Shield"],
      ["take_egg", "Egg"],
      ["fill", "Hourglass"],
      ["Augment Upgrader", "WandSparkles"],
    ]).get(choice.key || choice.name) ?? "Gift";
  return {
    name: choice.name,
    path: entry?.path ?? "",
    icon,
    cost: choice.price,
    effect: choice.effect,
  };
}

// Preserve holes when GSI reports physical slots. Unplaced entries use the
// first unreported slot in the same order as the coach's active-item list.
export function activeSlots(
  active: Entry[],
  positions?: Record<string, string>,
) {
  const list: (Entry | null)[] = Array(6).fill(null);
  const unmatched = [...active];
  for (let i = 0; i < 6; i++) {
    const id = positions?.[i];
    if (!id) continue;
    const index = unmatched.findIndex(
      (e) => [e.collection, e.kind, e.key].join("/") === id,
    );
    if (index !== -1) list[i] = unmatched.splice(index, 1)[0];
  }
  return list.map((e) => e ?? unmatched.shift() ?? null);
}

export function conciseReason(text: string, effect?: string) {
  if (!effect) return text;
  return text
    .replace(effect + ". ", "")
    .replace(effect + ".", "")
    .trim();
}
