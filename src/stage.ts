import type { Scan } from "./vision";

type Hint = {
  stage: "wave" | "boss" | "approach" | "final";
  label: string;
};
type Pixels = Uint8Array | Uint8ClampedArray;

// English combat HUD only. Never infer a wave from the countdown, gold,
// elapsed time or the number of previous shops. Require exact digits.
export function stageMarker(scan: Scan): string | undefined {
  const { width, height } = scan;
  if (!(height > 0 && width / height >= 1.5)) return;
  const units = height / 1440;
  const title = (y: number, dy: number) =>
    scan.words
      .filter(
        (w) =>
          w.w > 0 &&
          w.h >= 8 * units &&
          w.h <= 26 * units &&
          Math.abs(w.y + w.h / 2 - y * units) <= dy * units &&
          Math.abs(w.x + w.w / 2 - width / 2) < 120 * units,
      )
      .sort((a, b) => a.x - b.x)
      .map((w) => w.text)
      .join("")
      .toUpperCase()
      .replace(/\s+/g, "")
      .replace(/[–—−]/g, "-")
      .replace(/^-+|-+$/g, "");
  // The backstage sign before the last fight. It tells the last shop apart even
  // when Aegis opened late or missed the title of stage 3-3.
  if (/NEXT:?GRANDFINALE$/.test(title(101, 14))) return "3-3";
  const small = title(16, 5);
  const final = title(42, 8) === "GRANDFINALE";
  if (final) return !small ? "GF" : undefined;
  const wave = /^STAGE([1-3]-[1-3])$/.exec(small);
  if (wave) return wave[1];
  const finale = /^STAGE([12]):?FINALE$/.exec(small);
  if (finale) return finale[1] + "-F";
  const event = /^SIDESHOW([12])$/.exec(small);
  return event ? "S" + event[1] : undefined;
}

// The 13px type often loses the digits in Windows OCR. These fingerprints
// average 2–3 independent 1400×586 preview frames per English title. One hex
// digit per luminance sample. No clock values or stage timing enter the match.
// Ordinary title: 11 columns by 7 rows. Grand Finale: 22 by 6, lower down.
const fingerprints = Object.entries({
  "1-1":
    "23388a871332331b12a9334443725934410008208000200016580002000010000020001001000",
  "1-2":
    "233839249332332b1251334452b23535510009903700200018049002000010000020010010000",
  "1-3":
    "233939249332331b1251334442b23575510009903000200018045002000010110020001111000",
  "1-F":
    "294a222523819c1122732a39a3433733a18980006209271800052082001000100010000110000",
  S1: "2326622367323151111bb3442242229b510000000090200840000902000000100020000010000",
  "2-1":
    "233839242332332b12b9334452b23b35510009903000200018060002000000000020000111000",
  "2-2":
    "233859347332332b12c1334442a23b35410009805000200018069002000010000020000011000",
  "2-3":
    "233859248332232b12c1334452a33b65410009805000200018065002000010010020000001000",
  "2-F":
    "282722242388c72222502b6bb2433523a1a9a0004009692904040081000000100010000111000",
  S2: "2325271786322292a42ab344222a914a510020950080200908000602000001000020000010000",
  "3-1":
    "233839232332331b12b8334442b2383441000880a000200019090002000010000020000011000",
  "3-2":
    "233859248332332b12b1334452a33935510009809000200019099002000010000020000000000",
  "3-3":
    "233859248332332b12b1334452a33965510009809000200019095002000010010020000011000",
  GF: "10200000000000000022101120000000010000000221601b00b80b0b0040900001a60905b7000a0050a000b247099999090900002000021000000000000000000113",
}).map(([marker, hex]) => ({
  marker,
  target: Uint8Array.from(hex.split(""), (c) => parseInt(c, 16) * 17),
}));

function detect(data: Pixels, width: number, height: number) {
  const scale = height / 586;
  const grid = (grand: boolean) => {
    const output: number[] = [];
    const rows = grand ? 6 : 7,
      cols = grand ? 22 : 11;
    for (let r = 0; r < rows; r++) {
      const y = Math.floor(((grand ? 11 + 2 * r : 3 + r) + 0.5) * scale);
      for (let c = 0; c < cols; c++) {
        const x = Math.floor(
          width / 2 + ((grand ? -42 + 4 * c : -33 + 6 * c) + 0.5) * scale,
        );
        const i = (y * width + x) * 4;
        output.push((data[i] + 2 * data[i + 1] + data[i + 2]) / 4);
      }
    }
    return output;
  };
  const small = grid(false),
    grand = grid(true);
  let best = Infinity,
    second = Infinity,
    winner: string | undefined;
  for (const { marker, target } of fingerprints) {
    const values = marker === "GF" ? grand : small;
    let sum = 0;
    for (let i = 0; i < target.length; i++) sum += (values[i] - target[i]) ** 2;
    const error = sum / target.length;
    if (error < best) {
      second = best;
      best = error;
      winner = marker;
    } else if (error < second) second = error;
  }
  // Require RMS error ≤10/255 AND a 25% lead over the next closest glyph.
  // Different layouts, faded panels, occlusion and ambiguous digits abstain.
  if (best <= 100 && best < second * 0.75 ** 2) return winner;
}

export function stagePixels(
  data: Pixels,
  width: number,
  height: number,
): string | undefined {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    height < 500 ||
    width < 1.5 * height ||
    data.length !== width * height * 4
  )
    return;
  return detect(data, width, height);
}

export async function readStage(scan: Scan): Promise<string | undefined> {
  const text = stageMarker(scan);
  if (
    !scan.preview?.startsWith("data:image/jpeg;base64,") ||
    typeof Image === "undefined"
  )
    return text;
  try {
    const image = new Image();
    image.src = scan.preview;
    await image.decode();
    const w = image.naturalWidth,
      h = image.naturalHeight;
    if (h < 500 || w < h * 1.5) return text;
    const strip = document.createElement("canvas");
    strip.width = w;
    strip.height = Math.ceil((22 * h) / 586);
    const ctx = strip.getContext("2d");
    if (!ctx) return text;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, strip.height);
    const visual = detect(pixels.data, w, h);
    if (visual && text && text !== visual) return;
    return visual ?? text;
  } catch {
    return text;
  }
}

function upcoming(marker: string): Hint | undefined {
  if (/^S[12]$/.test(marker))
    return { stage: "wave", label: "Sideshow " + marker[1] };
  if (!/^[1-3]-[1-3]$/.test(marker)) return;
  const stage =
    marker === "3-3"
      ? "final"
      : marker === "3-2"
        ? "approach"
        : marker.endsWith("-3")
          ? "boss"
          : "wave";
  return { stage, label: "Stage " + marker };
}

export class StageWatch {
  private previous?: string;
  private current?: string;
  private misses = 0;
  reset() {
    this.previous = undefined;
    this.current = undefined;
    this.misses = 0;
  }
  // Call once per scan, including unknown and backstage frames. Reset when
  // the live session changes or watching stops. Two observed finale titles
  // clear the old hint because the next decision has no known combat stage.
  step(marker?: string): Hint | undefined {
    if (!fingerprints.some((t) => t.marker === marker)) marker = undefined;
    if (marker && marker === this.previous) {
      this.current = marker;
      this.misses = 0;
    } else if (++this.misses > 100) this.current = undefined;
    this.previous = marker;
    return this.current ? upcoming(this.current) : undefined;
  }
}
