import icons from "./icons.json" with { type: "json" };
import type { Scan } from "./vision";
import type { Entry } from "./reference";

// Selecting a teammate replaces the inventory HUD but leaves GSI on the
// local player. Never search the scoreboard or chat for a hero name.
export function focusedHero(scan: Scan, entries: Entry[]): string | undefined {
  if (!(scan.height > 0 && scan.width > 0) || !Array.isArray(scan.words))
    return;
  const scale = 1440 / scan.height;
  const left = (x: number) => (x - scan.width / 2) * scale + 1720;
  const words = scan.words
    .filter((w) => {
      const x = left(w.x + w.w / 2);
      return (
        Math.abs(x - 1314) < 128 &&
        Math.abs((w.y + w.h / 2) * scale - 1234) <= 5 &&
        w.h * scale >= 6 &&
        w.h * scale <= 26 &&
        w.w > 0
      );
    })
    .sort((a, b) => a.x - b.x);
  if (!words.length) return;
  const last = words[words.length - 1];
  if (Math.abs(left((words[0].x + last.x + last.w) / 2) - 1314) > 13) return;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const name = norm(words.map((w) => w.text).join(""));
  if (name.length < 3) return;
  return entries.find(
    (e) =>
      e.collection === "midway" && e.kind === "hero" && norm(e.name) === name,
  )?.name;
}

export type SocketColor =
  "green" | "blue" | "purple" | "yellow" | "red" | "empty";
export type SocketIcon = {
  /** GSI slot, zero based. Never a backpack slot. */
  slot: number;
  /** Catalog id. Require GSI corroboration if the art is ambiguous. */
  host: string;
  occupied: number;
  empty: number;
  /** Order follows the staggered HUD dots, bottom to top. */
  colors: SocketColor[];
  /** Red borders on non-red centers, zero based. A hint, not proof of a penalty. */
  redRims: number[];
};
type Hud = { width: number; height: number; rgba: string };
const templates = Object.entries(icons).map(([host, data]) => ({
  host,
  rgb: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
}));
type Pixel = (x: number, y: number, channel: number) => number;

// The input is the native-resolution bottom-center item panel, not the
// reduced JPEG. At 1440p a socket center is only four unblended pixels wide.
// Check the light / dark / light upper rail across multiple item columns.
function panel(pixel: Pixel) {
  let found = 0;
  for (const x of [29, 57, 119, 160, 228, 250]) {
    const top = pixel(x, 7, 1),
      trough = Math.min(pixel(x, 10, 1), pixel(x, 11, 1)),
      edge = Math.max(pixel(x, 11, 1), pixel(x, 12, 1));
    // A green screen tint during a transition can turn empty sockets dark
    // enough to disappear. Do not turn an incomplete strip into a full item.
    if (
      top > 62 &&
      pixel(x, 7, 0) >= top - 4 &&
      trough < 32 &&
      edge > trough + 14
    )
      found++;
  }
  return found >= 4;
}

function item(pixel: Pixel, x: number, y: number) {
  const v = new Float32Array(108);
  const keep: number[] = [];
  // Exclude the socket strip, corner hotkey and right-hand charge badge.
  for (let j = 0; j < 6; j++)
    for (let i = 0; i < 6; i++) {
      if ((i < 2 && (j >= 2 || j === 0)) || (i >= 4 && j >= 4)) continue;
      const left = x + Math.round((80 * i) / 6),
        top = y + j * 10;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dx = 0; dx < 12; dx += 2)
          for (let dy = 0; dy < 10; dy += 2)
            sum += pixel(left + dx + 1, top + dy + 1, c);
        const index = (j * 6 + i) * 3 + c;
        v[index] = sum / 30;
        keep.push(index);
      }
    }
  // Fit a brightness multiplier. Reject both distant and near-tied art.
  let best = Infinity,
    next = Infinity,
    host = "",
    brightness = 0;
  const power = keep.reduce((sum, k) => sum + v[k] ** 2, 0);
  if (power < keep.length * 25 ** 2) return "";
  for (const template of templates) {
    let dot = 0,
      norm = 0;
    for (const k of keep) {
      norm += template.rgb[k] ** 2;
      dot += v[k] * template.rgb[k];
    }
    if (!norm) continue;
    const residual = Math.sqrt(Math.max(0, 1 - (dot * dot) / (norm * power)));
    if (residual < best) {
      next = best;
      best = residual;
      host = template.host;
      brightness = dot / norm;
    } else if (residual < next) next = residual;
  }
  return best < 0.3 &&
    next > best + 0.065 &&
    brightness >= 0.65 &&
    brightness <= 1.38
    ? host
    : "";
}

const colors: [SocketColor, number, number, number][] = [
  ["green", 3, 213, 26],
  ["blue", 3, 150, 251],
  ["purple", 253, 43, 253],
  ["yellow", 254, 237, 6],
  ["red", 252, 48, 4],
  ["empty", 40, 40, 40],
];
const ring: [number, number][] = [];
for (let y = -6; y < 6; y++)
  for (let x = -6; x < 6; x++) {
    if (Math.abs(Math.hypot(x + 0.5, y + 0.5) - 4.9) < 0.75) ring.push([x, y]);
  }
function dot(
  pixel: Pixel,
  x: number,
  y: number,
  native: boolean,
): { color: SocketColor; rim: boolean } | "uncertain" | undefined {
  let r = 0,
    g = 0,
    b = 0;
  for (let dy = -2; dy < 2; dy++)
    for (let dx = -2; dx < 2; dx++) {
      r += pixel(x + dx, y + dy, 0);
      g += pixel(x + dx, y + dy, 1);
      b += pixel(x + dx, y + dy, 2);
    }
  r /= 16;
  g /= 16;
  b /= 16;
  const match = colors.find(
    ([name, red, green, blue]) =>
      Math.max(Math.abs(r - red), Math.abs(g - green), Math.abs(b - blue)) <
      (name === "empty" ? 9 : 40),
  );
  if (!match) return;
  const color = match[0];
  if (color === "empty") {
    // Dark item art can be the same shade as an empty socket. Require the
    // two-pixel diagonal white glint on the southeast lip of the ring.
    if (native) {
      for (let c = 0; c < 3; c++) {
        if (pixel(x + 3, y + 2, c) < 195 || pixel(x + 2, y + 3, c) < 195)
          return "uncertain";
      }
    } else {
      // Resampling spreads a glint over neighboring pixels.
      let glints = 0;
      for (let dx = 1; dx <= 4; dx++)
        for (let dy = 1; dy <= 4; dy++) {
          if (
            Math.min(
              pixel(x + dx, y + dy, 0),
              pixel(x + dx, y + dy, 1),
              pixel(x + dx, y + dy, 2),
            ) >= 147
          )
            glints++;
        }
      if (glints < 2) return "uncertain";
    }
    return { color, rim: false };
  }
  let contrasting = 0,
    redEdge = 0;
  for (const [dx, dy] of ring) {
    const rr = pixel(x + dx, y + dy, 0),
      gg = pixel(x + dx, y + dy, 1),
      bb = pixel(x + dx, y + dy, 2);
    if (Math.max(Math.abs(rr - r), Math.abs(gg - g), Math.abs(bb - b)) > 90)
      contrasting++;
    if (rr > gg + 35 && rr > bb + 32) redEdge++;
  }
  if (contrasting < 0.58 * ring.length) return;
  return { color, rim: color !== "red" && redEdge >= 0.5 * ring.length };
}

export function socketIcons(
  scan: Pick<Scan, "width" | "height"> & { hud?: Hud },
): SocketIcon[] {
  const h = scan.hud;
  if (
    !h ||
    scan.height < 1080 ||
    scan.height > 4320 ||
    scan.width < scan.height ||
    !Number.isSafeInteger(scan.width) ||
    !Number.isSafeInteger(scan.height)
  )
    return [];
  const scale = scan.height / 1440;
  if (
    h.width !== Math.round(290 * scale) ||
    h.height !== Math.round(150 * scale) ||
    typeof h.rgba !== "string" ||
    h.rgba.length !== 4 * Math.ceil((h.width * h.height * 4) / 3)
  )
    return [];
  let data = "";
  try {
    data = atob(h.rgba);
  } catch {
    return [];
  }
  if (data.length !== h.width * h.height * 4) return [];
  const pixel: Pixel = (x, y, c) =>
    data.charCodeAt(
      (Math.floor((y + 0.5) * scale) * h.width +
        Math.floor((x + 0.5) * scale)) *
        4 +
        c,
    );
  if (!panel(pixel)) return [];
  const reads: SocketIcon[] = [];
  for (let slot = 0; slot < 6; slot++) {
    const left = 18 + (slot % 3) * 88,
      top = 18 + Math.floor(slot / 3) * 64;
    const colors: SocketColor[] = [],
      redRims: number[] = [];
    let gap = false,
      conflict = false;
    for (let i = 0; i < 8; i++) {
      const p = dot(
        pixel,
        left + 9 + 9 * (i % 2),
        top + 52 - i * 5,
        scan.height === 1440,
      );
      if (!p) {
        gap = true;
        continue;
      }
      if (p === "uncertain") {
        if (!gap) conflict = true;
        break;
      }
      if (gap) {
        conflict = true;
        break;
      }
      colors.push(p.color);
      if (p.rim) redRims.push(i);
    }
    if (!colors.length || conflict) continue;
    const host = item(pixel, left, top);
    const empty = colors.filter((c) => c === "empty").length;
    reads.push({
      slot,
      host,
      colors,
      redRims,
      occupied: colors.length - empty,
      empty,
    });
  }
  return reads;
}
