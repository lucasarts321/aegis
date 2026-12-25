import type { Scan } from "./vision";
import type { Entry } from "./reference";
import { focusedHero } from "./socket-icons.ts";

// Details around the shop that the game feed does not report: the reroll
// quote, the hero's stats and augments left unused beside the inventory.
export type Reroll = { cost: number; free?: number };
export type Loose = "Augment Upgrader" | "Augment Cleanser" | "augment";
export type HudRead = {
  reroll?: Reroll;
  attackSpeed?: number;
  magicResistance?: number;
  /** Both with their green bonus. Absent when only part of it was read. */
  damage?: number;
  armor?: number;
  loose?: Loose[];
};

// Positions are relative to the centre of a 1440-high window.
function place(scan: Scan) {
  const k = 1440 / scan.height;
  return (w: { x: number; y: number; w: number; h: number }) => ({
    x: (w.x + w.w / 2 - scan.width / 2) * k,
    y: (w.y + w.h / 2) * k,
  });
}

export function readReroll(scan: Scan): Reroll | undefined {
  const at = place(scan);
  const line = scan.words
    .map((w) => ({ text: w.text, ...at(w) }))
    .filter((w) => w.y > 1160 && w.y < 1215 && w.x > -60 && w.x < 260)
    .sort((a, b) => a.x - b.x)
    .map((w) => w.text)
    .join(" ");
  const label = /\bshop\b\s*(.*)$/i.exec(line);
  if (!label) return;
  const free = /^free\s*\(\s*(\d)\s*\)?/i.exec(label[1]);
  if (free) return Number(free[1]) ? { cost: 0, free: +free[1] } : undefined;
  if (/^free\b/i.test(label[1])) return { cost: 0 };
  const quote = /^(\d{2,3}|\d[,.]\d{3})(?!\S)/.exec(label[1]);
  if (!quote) return;
  const cost = Number(quote[1].replace(/\D/g, ""));
  return cost >= 50 && cost <= 5000 ? { cost } : undefined;
}

function stats(scan: Scan) {
  const at = place(scan);
  const row = (y: number) =>
    (scan.statWords ?? [])
      .map((w) => ({ text: w.text, ...at(w) }))
      .filter((w) => Math.abs(w.y - y) < 12)
      .sort((a, b) => a.x - b.x)
      .map((w) => w.text)
      .join("");
  // "+" alone says there is a green bonus whose digits went unread.
  const total = (y: number) => {
    const words = (scan.statWords ?? []).filter(
      (w) => Math.abs(at(w).y - y) < 13,
    );
    const base = words
      .filter((w) => !w.text.startsWith("+"))
      .sort((a, b) => a.x - b.x)
      .map((w) => w.text.replace(/^\D+|\D+$/g, ""))
      .join("");
    const green = words.filter((w) => w.text.startsWith("+"));
    const digits = green.map((w) => w.text.replace(/\D/g, "")).filter((t) => t);
    if (!/^\d{1,4}$/.test(base) || digits.length > 1) return;
    // A lone digit is more often the end of a longer bonus.
    if (green.length && !/^\d{2,4}$/.test(digits[0] ?? "")) return;
    return Number(base) + Number(digits[0] ?? 0);
  };
  const damage = total(1270),
    armor = total(1329);
  const speed = /^(\d{2,3})$/.exec(row(1303));
  // The capture stops before the percent sign, so a single digit is partial.
  const magic = /^([1-9]\d)$/.exec(row(1362));
  return {
    ...(speed && +speed[1] >= 20 ? { attackSpeed: +speed[1] } : {}),
    ...(magic ? { magicResistance: +magic[1] } : {}),
    ...(damage !== undefined ? { damage } : {}),
    ...(armor !== undefined ? { armor } : {}),
  };
}

// Unused augments and tools stack downward on the dark panel beside the
// inventory. Scenery shows through above the panel's curved edge, so only the
// lower half of the first position is used to decide whether one is there.
const first = { x: 29, y: 26 };
const step = 50;
export function readLoose(scan: Scan): Loose[] | undefined {
  const h = scan.beside;
  if (!h || scan.height < 1080 || scan.width < scan.height) return;
  const scale = scan.height / 1440;
  if (
    h.width !== Math.round(60 * scale) ||
    h.height !== Math.round(156 * scale)
  )
    return;
  let data = "";
  try {
    data = atob(h.rgba);
  } catch {
    return;
  }
  if (data.length !== h.width * h.height * 4) return;
  const pixel = (x: number, y: number) => {
    const i =
      (Math.min(h.height - 1, Math.floor((y + 0.5) * scale)) * h.width +
        Math.min(h.width - 1, Math.floor((x + 0.5) * scale))) *
      4;
    return [0, 1, 2].map((c) => data.charCodeAt(i + c));
  };
  const share = (
    cy: number,
    box: [number, number, number, number],
    test: (r: number, g: number, b: number) => boolean,
  ) => {
    let hits = 0,
      total = 0;
    for (let x = box[0]; x <= box[2]; x++)
      for (let y = box[1]; y <= box[3]; y++) {
        const [r, g, b] = pixel(first.x + x, cy + y);
        total++;
        if (test(r, g, b)) hits++;
      }
    return hits / total;
  };
  const bright = (r: number, g: number, b: number) => Math.max(r, g, b) > 105;
  // The bare panel between and beside the icons must look like dark wood.
  if (share(first.y, [-24, 118, 14, 126], bright) > 0.05) return;
  const found: Loose[] = [];
  for (let i = 0; i < 2; i++) {
    const cy = first.y + i * step;
    if (share(cy, [-18, 5, 18, 18], bright) < 0.14) break;
    const gold = share(
      cy,
      [2, 4, 16, 18],
      (r, g, b) => r > 190 && g > 120 && b < 90,
    );
    const red = share(
      cy,
      [-10, -10, 8, 8],
      (r, g, b) => r > 120 && g < 60 && b < 70,
    );
    const bronze = share(
      cy,
      [-19, -10, -10, 14],
      (r, g, b) => r > 130 && r - b > 45 && g > b && r - g > 25 && r - g < 90,
    );
    found.push(
      gold > 0.3 && bronze > 0.25
        ? "Augment Upgrader"
        : gold > 0.3 && red > 0.25
          ? "Augment Cleanser"
          : "augment",
    );
  }
  return found;
}

// The same panel describes a teammate while they are selected or followed.
export function readHud(scan: Scan, entries: Entry[], hero: string): HudRead {
  const reroll = readReroll(scan);
  const mine = focusedHero(scan, entries) === hero;
  const loose = mine ? readLoose(scan) : undefined;
  return {
    ...(reroll ? { reroll } : {}),
    ...(mine ? stats(scan) : {}),
    ...(loose ? { loose } : {}),
  };
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
// Tiny HUD text flickers. Accept a value once two reads in a row agree, and
// keep it until another value does. A reroll quote never outlives its shop.
export class HudWatch {
  private last: HudRead = {};
  private stable: HudRead = {};
  private lost = 0;
  private blank = 0;
  reset() {
    this.last = {};
    this.stable = {};
    this.lost = 0;
    this.blank = 0;
  }
  step(next: HudRead): HudRead {
    const out: HudRead = { ...this.stable };
    const settle = <K extends keyof HudRead>(k: K) => {
      if (next[k] !== undefined && same(next[k], this.last[k]))
        out[k] = next[k];
    };
    settle("attackSpeed");
    settle("magicResistance");
    settle("damage");
    settle("armor");
    settle("loose");
    settle("reroll");
    // A bonus that grew a digit can go unread. Old totals would mislead then.
    this.blank =
      next.damage === undefined || next.armor === undefined
        ? this.blank + 1
        : 0;
    if (this.blank > 6) {
      if (next.damage === undefined) delete out.damage;
      if (next.armor === undefined) delete out.armor;
    }
    this.lost = next.reroll ? 0 : this.lost + 1;
    if (this.lost > 6) delete out.reroll;
    this.last = next;
    if (!same(out, this.stable)) this.stable = out;
    return this.stable;
  }
}
