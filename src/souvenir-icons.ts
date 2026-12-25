import type { Scan } from "./vision";
import type { Entry } from "./reference";
import descriptors from "./souvenir-icons.json" with { type: "json" };

// The HUD crops each souvenir to a circle. Stay clear of the frame and badge.
const cells: { x: number; y: number; index: number }[] = [];
for (let i = 0; i < 100; i++) {
  const x = (i % 10) - 4.5,
    y = Math.floor(i / 10) - 4.5;
  if (x * x + y * y < 4.1 ** 2) cells.push({ x, y, index: i * 3 });
}
const channels = cells.length * 3;
const icons = Object.entries(descriptors).map(([key, data]) => {
  const rgb = atob(data);
  const values = new Uint8Array(channels);
  let cursor = 0;
  for (const { index } of cells) {
    for (let c = 0; c < 3; c++) values[cursor++] = rgb.charCodeAt(index + c);
  }
  return { key, values };
});

// Check spatial structure independently of the mean color of each channel.
function correlation(sample: Float32Array, template: Uint8Array) {
  let a2 = 0,
    b2 = 0,
    ab = 0;
  for (let c = 0; c < 3; c++) {
    let a = 0,
      b = 0;
    for (let i = c; i < channels; i += 3) {
      const x = sample[i],
        y = template[i];
      a += x;
      b += y;
      a2 += x * x;
      b2 += y * y;
      ab += x * y;
    }
    a2 -= (a * a) / cells.length;
    b2 -= (b * b) / cells.length;
    ab -= (a * b) / cells.length;
  }
  return a2 > 0 && b2 > 0 ? ab / Math.sqrt(a2 * b2) : 0;
}

/** The souvenir drawn in a round badge, or nothing when it is not clear. */
export function nearest(pixels: ImageData, x: number, y: number, size: number) {
  const { width, height, data } = pixels;
  const radius = size / 2 + 1;
  if (x < radius || x + radius >= width || y < radius || y + radius >= height)
    return;
  const sample = new Float32Array(channels);
  const errors = new Float64Array(icons.length).fill(Infinity);
  let min = Infinity,
    best = -1,
    similarity = 0;
  // Small shifts account for rounding when the game draws the HUD and when
  // the Windows JPEG encoder downsizes the capture. Each icon gets one vote.
  for (const dx of [-0.6, 0, 0.6]) {
    for (const dy of [-0.6, 0, 0.6]) {
      let cursor = 0;
      for (const cell of cells) {
        let r = 0,
          g = 0,
          b = 0;
        for (const u of [-0.25, 0.25]) {
          for (const v of [-0.25, 0.25]) {
            const px = Math.floor(x + dx + ((cell.x + u) * size) / 10);
            const py = Math.floor(y + dy + ((cell.y + v) * size) / 10);
            const k = (py * width + px) * 4;
            r += data[k];
            g += data[k + 1];
            b += data[k + 2];
          }
        }
        sample[cursor++] = r / 4;
        sample[cursor++] = g / 4;
        sample[cursor++] = b / 4;
      }
      // Compare against *all* souvenirs first. Restricting the candidates to
      // this hero up front would force a false positive for shared artwork.
      for (let j = 0; j < icons.length; j++) {
        const ref = icons[j].values;
        let distance = 0;
        for (let k = 0; k < channels; k++) {
          distance += (sample[k] - ref[k]) ** 2;
          if (distance >= errors[j]) break;
        }
        if (distance < errors[j]) errors[j] = distance;
        if (distance < min) {
          best = j;
          min = distance;
          similarity = correlation(sample, ref);
        }
      }
    }
  }
  const error = Math.sqrt(min / channels);
  if (best < 0) return;
  errors[best] = Infinity;
  const lead = Math.sqrt(Math.min(...errors) / channels) - error;
  // A dark icon like Old Pebble matches less closely when it stands alone.
  // Then no other souvenir may come near it.
  const close = error <= 26 && similarity >= 0.86 && lead >= 10,
    alone = error <= 28 && similarity >= 0.79 && lead >= 16;
  return close || alone ? icons[best].key : undefined;
}

function hudRows(scan: Scan) {
  const { width, height, words } = scan;
  if (height < 540 || width < height * 1.5) return 0;
  const headers = words.filter((w) => /^souvenirs$/i.test(w.text.trim()));
  if (headers.length !== 1) return 0;
  const label = headers[0];
  const u = height / 1080;
  const right = (width - label.x - label.w / 2) / u;
  const bottom = (height - label.y - label.h / 2) / u;
  if (Math.abs(right - 360) > 16 || label.h / u < 7 || label.h / u > 20)
    return 0;
  const extra = Math.round((bottom - 92) / 72);
  return extra >= 0 && extra <= 2 && Math.abs(bottom - 92 - extra * 72) <= 10
    ? extra + 1
    : 0;
}

/** Positive evidence only. Missing icons can be obscured by cooldowns or
 * tooltips, so an empty or partial result must never clear owned souvenirs. */
export function matchSouvenirs(
  scan: Scan,
  entries: Entry[],
  hero: string,
  pixels: ImageData,
): Entry[] {
  return souvenirRow(scan, entries, hero, pixels).found;
}

/** Dota draws souvenirs in the order they were picked, so the leftmost of a
 * complete row is the first one. `first` is missing when a gap shows that an
 * icon went unread. */
export function souvenirRow(
  scan: Scan,
  entries: Entry[],
  hero: string,
  pixels: ImageData,
): { found: Entry[]; first?: Entry } {
  const none = { found: [] };
  const rows = hudRows(scan);
  const { width, height, data } = pixels;
  if (
    !rows ||
    !hero ||
    height < 480 ||
    data.length !== width * height * 4 ||
    Math.abs(height - (scan.height * width) / scan.width) > 1
  )
    return none;
  const u = height / 1080;
  const allowed = new Map(
    entries
      .filter(
        (e) =>
          e.collection === "midway" &&
          e.kind === "souvenir" &&
          e.pool?.includes(hero),
      )
      .map((e) => [e.key, e]),
  );
  if (!allowed.size) return none;
  const found = new Set<Entry>();
  let first: Entry | undefined;
  // Panorama uses a bottom-right 220-unit panel, with a right margin of 240.
  // 64-unit badges have negative 10-unit side margins, yielding 44-unit pitch.
  // Centered odd and even rows occupy disjoint positions. Reject a mixed row.
  for (let row = rows - 1; row >= 0; row--) {
    const line: Entry[] = [],
      spots: number[] = [];
    let parity;
    for (let n = -3; n <= 3; n++) {
      const x = width - (350 - n * 22) * u;
      const y = height - (46 + row * 72) * u;
      const key = nearest(pixels, x, y, 44 * u);
      if (!key) continue;
      const entry = allowed.get(key);
      const even = n % 2 === 0;
      if (
        !entry ||
        (parity !== undefined && parity !== even) ||
        line.includes(entry)
      )
        return none;
      parity = even;
      line.push(entry);
      spots.push(n);
    }
    for (const e of line) found.add(e);
    // A full row is centered and has no gaps.
    if (
      row === rows - 1 &&
      spots.length &&
      spots[0] + spots.at(-1)! === 0 &&
      spots.at(-1)! - spots[0] === 2 * (spots.length - 1)
    )
      first = line[0];
  }
  return { found: [...found], first };
}

export async function readSouvenirs(
  scan: Scan,
  entries: Entry[],
  hero: string,
): Promise<Entry[]> {
  if (
    !hero ||
    !hudRows(scan) ||
    !scan.preview.startsWith("data:image/jpeg;base64,")
  )
    return [];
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
    return matchSouvenirs(
      scan,
      entries,
      hero,
      context.getImageData(0, 0, canvas.width, canvas.height),
    );
  } catch {
    // Optional image evidence must not interrupt offer recognition.
    return [];
  }
}
