import type { SocketItem } from "./sockets";

/** What a first souvenir starts with, from the event's item file, for the
 * stat its augments raise most. */
const starts: Record<string, { stat: string; value: number; unit: string }> = {
  "Seed Repeater": { stat: "Acorn Shot chance", value: 24, unit: "%" },
  "Old Pebble": { stat: "Armor per growth", value: 1, unit: "" },
};
/** The first souvenir's own number with every socketed augment that was read,
 * assuming the game adds them up. "+" when some sockets are still unknown. */
export function engineTotal(rows: SocketItem[], opener: string | undefined) {
  const start = opener ? starts[opener] : undefined;
  if (!start || !rows.length) return;
  let total = start.value,
    unknown = 0;
  for (const row of rows) {
    const read = row.bindings ?? [];
    unknown += Math.max(0, row.occupied - read.length);
    for (const { effect } of read) {
      const [subject, ...rest] = effect.split(" · ");
      if (subject !== opener) continue;
      for (const part of rest.join(" · ").split(" / ")) {
        const m = /^(.+?) ([+-]\d+(?:\.\d+)?)%?$/.exec(part.trim());
        if (m && m[1] === start.stat) total += Number(m[2]);
      }
    }
  }
  return total + start.unit + (unknown ? "+" : "") + " " + start.stat;
}
