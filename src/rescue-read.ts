import type { Scan, Word } from "./vision";
import type { Entry } from "./reference";
import { readEncounter } from "./event-read.ts";
import { readCrumpyActions } from "./crumpy-actions.ts";

export type Npc =
  | "Crumpy"
  | "Tubby"
  | "Pogo"
  | "Zappy"
  | "Keeno"
  | "Bashy"
  | "Splashy"
  | "Fortuna"
  | "Eggmund"
  | "Recycleseus"
  | "Shifty"
  | "Smitty"
  | "Ditto"
  | "Asmodeal"
  | "Doozy"
  | "Rubick";
export type Choice = {
  name: string;
  effect: string;
  key?: string;
  price?: number;
  gold?: number;
  gain?: string;
  loss?: string;
  from?: string;
  to?: string;
};
export type RescueBoard = {
  npc: Npc;
  reliable: boolean;
  choices: Choice[];
  selecting?: boolean;
  hovered?: string;
  hoveredEffect?: string;
  /** Parts to check by eye. Only set on an unreliable, best-effort board. */
  unsure?: string[];
};

// Distances on a centered, 1440-high game window. Keep each card's title,
// description and any enlarged OCR read inside its own column.
const columns = [-126, 215, 556];
type ReadLine = (offset: number, y: number, radius?: number) => string;
function lines(scan: Scan, words: Word[]): ReadLine {
  const scale = 1440 / scan.height;
  const boxes = words
    .filter((w) => w.w > 0 && w.h * scale >= 8 && w.h * scale <= 42)
    .map((w) => ({
      x: (w.x + w.w / 2 - scan.width / 2) * scale,
      y: (w.y + w.h / 2) * scale,
      text: w.text,
    }))
    .filter((w) => w.y > 450 && w.y < 720)
    .sort((a, b) => a.x - b.x);
  return (offset, y, radius = 157) =>
    boxes
      .filter(
        (w) => Math.abs(w.x - offset) <= radius && Math.abs(w.y - y) <= 11,
      )
      .map((w) => w.text)
      .join("")
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/[.!]$/, "");
}

// Full-frame OCR can omit the small percent token. Require both numbers
// from one complete reading. Missing amounts may be supplied by a complete
// crop, but any contradictory value or sign invalidates that card.
function sizeEffect(title: string, descriptions: string[]): Choice | undefined {
  const grow = title === "growaugment";
  if (!grow && title !== "shrinkaugment") return;
  const pattern = grow
    ? /^gain([1-9]\d?%)?maxhpbutlose([1-9]\d{0,2})?movementspeed$/
    : /^gain([1-9]\d{0,2})?movementspeedbutlose([1-9]\d?%)?maxhp$/;
  const values = descriptions.filter(Boolean).map((d) => pattern.exec(d));
  const full = values.find((v) => v?.[1] && v[2]);
  if (
    !full ||
    values.some(
      (v) => !v || (v[1] && v[1] !== full[1]) || (v[2] && v[2] !== full[2]),
    )
  )
    return;
  const [, gain, loss] = full;
  return grow
    ? {
        name: "Grow Augment",
        effect: `+${gain} max HP / -${loss} movement speed`,
      }
    : {
        name: "Shrink Augment",
        effect: `+${gain} movement speed / -${loss} max HP`,
      };
}

function tubby(
  line: ReadLine,
  enlarged: ReadLine,
  x: number,
): Choice | undefined {
  if (line(x, 601) === "takethegold") {
    const quote = /^receive([1-9]\d{0,3})gold$/.exec(line(x, 636));
    if (!quote) return;
    return { name: "Take the Gold", effect: `+${quote[1]} gold` };
  }
  return sizeEffect(
    line(x, 619),
    [line, enlarged].map((read) => read(x, 653) + read(x, 683)),
  );
}

function pogo(line: ReadLine, x: number): Choice | undefined {
  const title = line(x, 601);
  const body = line(x, 636) + line(x, 666) + line(x, 696);
  if (
    title === "randomaugment" &&
    body === "receivearandomaugmentofarandomrarity"
  )
    return { name: "Random Augment", effect: "Random augment and rarity" };
  if (
    title === "augmentupgrader" &&
    body === "receiveatoolthatletsyouupgradeanaugmentby1rarity"
  )
    return { name: "Augment Upgrader", effect: "+1 rarity" };
  if (
    title === "2augmentcleansers" &&
    body === "receivetoolsthatcleanseeldritchcursesfromanaugment"
  )
    return { name: "2 Augment Cleansers", effect: "2 Eldritch cleanses" };
}

export function readRescue(
  scan: Scan,
  entries?: readonly Entry[],
): RescueBoard | undefined {
  if (!(scan.width > 0 && scan.height > 0)) return;
  if (scan.words.some((w) => /^crumpy$/i.test(w.text.trim()))) {
    const extra = readCrumpyActions(scan, entries);
    if (extra) return extra;
  }
  if (!scan.words.some((w) => /^(tubby|pogo)$/i.test(w.text.trim())))
    return readEncounter(scan);
  const line = lines(scan, scan.words);
  const title = line(-512, 475, 85);
  const npc =
    title === "tubby" ? "Tubby" : title === "pogo" ? "Pogo" : undefined;
  if (!npc) return readEncounter(scan);
  if (line(-512, 515, 145) !== "thanksforsavingme") return;
  const enlarged = lines(scan, scan.componentWords ?? []);
  const choices = columns
    .map((x) => (npc === "Tubby" ? tubby(line, enlarged, x) : pogo(line, x)))
    .filter((c): c is Choice => !!c);
  return {
    npc,
    choices,
    reliable: new Set(choices.map((c) => c.name)).size === 3,
  };
}
