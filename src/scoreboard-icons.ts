import type { Scan } from "./vision";
import type { Entry } from "./reference";
import { nearest } from "./souvenir-icons.ts";

/**
 * The souvenirs in one hero’s column of the scoreboard. The badges sit in a
 * centered row below their heading. Neighbors overlap, so one can be missed:
 * this only ever adds souvenirs.
 */
export function boardSouvenirs(
  scan: Scan,
  entries: Entry[],
  hero: string,
  column: { from: number; to: number },
  pixels: ImageData,
): Entry[] {
  const label = scan.words.find(
    (w) =>
      /^souvenirs$/i.test(w.text.trim()) &&
      w.x > column.from &&
      w.x < column.to,
  );
  if (!label || pixels.height < 480) return [];
  const k = pixels.width / scan.width,
    u = pixels.height / 1080;
  const pool = new Map(
    entries
      .filter(
        (e) =>
          e.collection === "midway" &&
          e.kind === "souvenir" &&
          e.pool?.includes(hero),
      )
      .map((e) => [e.key, e]),
  );
  const middle = (label.x + label.w / 2) * k,
    y = (label.y + label.h / 2) * k + 41 * u;
  // A row holds an odd or an even number of badges, never both.
  const rows = [0, 1].map((parity) => {
    const found: Entry[] = [];
    for (let n = -6 + parity; n <= 6; n += 2) {
      const x = middle + n * 21 * u;
      if (x < column.from * k || x > column.to * k) continue;
      const key = nearest(pixels, x, y, 41 * u);
      const entry = key ? pool.get(key) : undefined;
      if (entry && !found.includes(entry)) found.push(entry);
    }
    return found;
  });
  return rows[0].length && rows[1].length ? [] : [...rows[0], ...rows[1]];
}

export async function readBoardSouvenirs(
  scan: Scan,
  entries: Entry[],
  hero: string,
  column: { from: number; to: number },
) {
  if (!scan.preview.startsWith("data:image/jpeg;base64,")) return [];
  try {
    const image = new Image();
    image.src = scan.preview;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) return [];
    context.drawImage(image, 0, 0);
    return boardSouvenirs(
      scan,
      entries,
      hero,
      column,
      context.getImageData(0, 0, canvas.width, canvas.height),
    );
  } catch {
    return []; // The numbers never wait for the pictures.
  }
}
