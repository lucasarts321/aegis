import { scanCapacity } from "./special-shop.ts";
import type { Entry } from "./reference";
import { focusedHero } from "./socket-icons.ts";
import { souvenirRow } from "./souvenir-icons.ts";
import type { Scan, Reading } from "./vision";
import icons from "./icons.json" with { type: "json" };
import { fullRecipes } from "./recipes.ts";

// Midway recipe rows use a 42px image immediately left of a price at 1080p.
// Search just that region, never the entire HUD. An icon-only hit always needs
// confirmation since it might be a component the player already has.
const signatures = Object.entries(icons).map(([id, text]) => ({
  id,
  rgb: Uint8Array.from(atob(text), (c) => c.charCodeAt(0)),
}));
const sample = new Float32Array(108);
function nearest(pixels: ImageData, x: number, y: number, height: number) {
  const { width: w, height: h, data } = pixels;
  const width = height * 1.375;
  if (x < 0 || x + width >= w || y < 0 || y + height >= h) return;
  let t = 0;
  for (let row = 0; row < 6; row++)
    for (let col = 0; col < 6; col++) {
      let r = 0,
        g = 0,
        b = 0;
      for (const dy of [0.25, 0.75])
        for (const dx of [0.25, 0.75]) {
          const i =
            4 *
            (Math.floor(y + (height * (row + dy)) / 6) * w +
              Math.floor(x + (width * (col + dx)) / 6));
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
      sample[t++] = r / 4;
      sample[t++] = g / 4;
      sample[t++] = b / 4;
    }
  let best = 108 * 24 * 24,
    id = "";
  for (const icon of signatures) {
    let d = 0;
    for (let i = 0; i < 108; i++) {
      d += (sample[i] - icon.rgb[i]) ** 2;
      if (d >= best) break;
    }
    if (d < best) {
      best = d;
      id = icon.id;
    }
  }
  return id ? { id, d: Math.sqrt(best / 108) } : undefined;
}
// "Craftable from inventory" shows only a picture and a price for an item the
// player already has every part of. Name it only when the picture is clear.
function craftable(scan: Scan, pixels: ImageData, entries: Entry[]) {
  const u = scan.height / 611;
  const at = (w: { x: number; y: number; w: number; h: number }) => ({
    x: (w.x + w.w / 2 - scan.width / 2) / u + 730,
    y: (w.y + w.h / 2) / u,
  });
  const line = scan.words.filter((w) => {
    const { x, y } = at(w);
    return x > 480 && x < 940 && Math.abs(y - 462) < 6;
  });
  const offers: Reading["offers"] = [],
    unread: string[] = [];
  if (!line.some((w) => /^craftable$/i.test(w.text))) return { offers, unread };
  const k = pixels.width / scan.width;
  for (const w of line) {
    if (!/^(?:[1-9]\d{1,3}|[1-9]\d?[,.]\d{3})$/.test(w.text)) continue;
    // The price ends beside the coins. Numbers elsewhere belong to a tooltip.
    const end = at({ ...w, x: w.x + w.w / 2 }).x;
    if (end < 730 || end > 742) continue;
    const price = Number(w.text.replace(/\D/g, ""));
    const hits = new Map<string, number>();
    for (const height of [22, 24, 26])
      for (let gap = 6; gap <= 20; gap += 1)
        for (let dy = -6; dy <= 4; dy += 1) {
          const hit = nearest(
            pixels,
            (w.x - (gap + height * 1.375) * u) * k,
            (w.y + w.h / 2 + (dy - height / 2) * u) * k,
            height * u * k,
          );
          if (hit && fullRecipes[hit.id.split("/").pop()!])
            hits.set(hit.id, Math.min(hits.get(hit.id) ?? Infinity, hit.d));
        }
    const [best, next] = [...hits].sort((a, b) => a[1] - b[1]);
    const entry =
      best && best[1] < 18 && (!next || next[1] - best[1] >= 3)
        ? entries.find(
            (e) => [e.collection, e.kind, e.key].join("/") === best[0],
          )
        : undefined;
    if (entry)
      offers.push({
        id: best[0],
        name: entry.name,
        price,
        x: w.x,
        y: w.y,
        confidence: 1,
        pinnable: false,
      });
    else
      unread.push(
        "Craftable from inventory (" +
          price.toLocaleString("en-US") +
          "): couldn’t tell which item.",
      );
  }
  return { offers, unread };
}
// Heart positions differ between the disabled full-lives card and a buyable
// revive. Require a card anchor and a contiguous row of filled hearts.
function countLives(reading: Reading, pixels: ImageData) {
  if (
    !reading.maxLives &&
    !reading.offers.some((o) => o.id.endsWith("/dark_carnival_life_pickup"))
  )
    return;
  const { data, width, height } = pixels;
  if (height < 470 || width < height * 1.5) return;
  const u = height / 611;
  let count = 0;
  for (const cx of reading.maxLives ? [970, 986, 1003] : [957, 973, 989]) {
    let full = 0,
      empty = 0;
    for (let x = cx - 2; x <= cx + 2; x++)
      for (let y = 439; y <= 443; y++) {
        const i =
          4 *
          (Math.floor(width / 2 + (x - 730) * u) + Math.floor(y * u) * width);
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2];
        if (r > (reading.maxLives ? 80 : 125) && r - g > 50 && r - b > 60)
          full++;
        else if (r >= 25 && r <= 85 && g < 55 && b < 55 && r - g > 9) empty++;
      }
    if (reading.maxLives ? full >= 15 : full >= 20 && empty <= 2) count++;
    else if (empty >= 17 && !full) return reading.maxLives ? undefined : count;
    else return;
  }
  if (reading.maxLives ? count !== 3 : count === 3) return;
  return count;
}
// Paid augments can stay legible *after* purchase. Their heading and icon
// dim together. Compare the white heading with adjacent live shop type so
// a fade, a blank preview or a red unaffordable price isn't a sold signal.
function dimmed(scan: Scan, reading: Reading, pixels: ImageData) {
  const { width, height, data } = pixels;
  if (height < 470 || width < height * 1.5) return reading.offers;
  const k = height / 611;
  function title(x: number, y: number, dx: number) {
    let bright = 0,
      muted = 0;
    for (let i = Math.floor((y - 4) * k); i <= Math.floor((y + 4) * k); i++)
      for (
        let j = Math.floor(width / 2 + (x - 730 - dx) * k);
        j <= Math.floor(width / 2 + (x - 730 + dx) * k);
        j++
      ) {
        const p = 4 * (i * width + j);
        const v = Math.min(data[p], data[p + 1], data[p + 2]);
        if (v >= 115) bright++;
        else if (v >= 50) muted++;
      }
    return { bright, muted };
  }
  if (title(983, 74, 65).bright < 6) return reading.offers;
  return reading.offers.filter((o) => {
    const x = ((o.x - scan.width / 2) * 611) / scan.height + 730;
    const y = (o.y * 611) / scan.height;
    if (
      Math.abs(x - 986) > 4 ||
      !(Math.abs(y - 96) < 3 || (y > 186 && y < 385))
    )
      return true;
    const { bright, muted } = y < 180 ? title(964, y, 46) : title(1002, y, 52);
    return bright >= 3 || muted < 12;
  });
}
export function detectComponents(
  scan: Scan,
  reading: Reading,
  pixels: ImageData,
  entries: Entry[],
  hero = "",
): Reading {
  if (reading.round !== "shop") return reading;
  if (reading.layout === "panel") {
    const id = (e: Entry) => [e.collection, e.kind, e.key].join("/");
    // The panel shows a teammate's souvenirs while they are selected.
    const other = focusedHero(scan, entries);
    const row =
      !other || other === hero
        ? souvenirRow(scan, entries, hero, pixels)
        : { found: [] };
    const owned = row.found.map(id);
    const lives = countLives(reading, pixels);
    const offers = dimmed(scan, reading, pixels);
    const craft = craftable(scan, pixels, entries);
    for (const o of craft.offers)
      if (
        !offers.some((p) => p.id === o.id) &&
        offers.length < scanCapacity(offers)
      )
        offers.push(o);
    // A bought augment stays on screen, too dark to read. Nothing is missing.
    const gone = reading.offers.filter((o) => !offers.includes(o));
    const unread = [...(reading.unread ?? []), ...craft.unread].filter(
      (u) => !gone.some((o) => u.startsWith(o.name + ":")),
    );
    return {
      ...reading,
      offers,
      owned,
      ...(row.first ? { first: id(row.first) } : {}),
      lives,
      ...(unread.length ? { unread } : {}),
    };
  }
  const h = scan.height,
    k = pixels.width / scan.width,
    u = (h * k) / 1080;
  const offers = [...reading.offers];
  const anchors = scan.words.filter(
    (w) =>
      /^\d{2,5}$|^\d{1,2},\d{3}$/.test(w.text) &&
      w.h / h >= 0.009 &&
      w.h / h <= 0.03 &&
      w.y / h > 0.2 &&
      w.y / h < 0.8,
  );
  for (const w of anchors.slice(0, 32)) {
    if (offers.length >= scanCapacity(offers)) break;
    const price = Number(w.text.replace(",", ""));
    if (
      !price ||
      offers.some(
        (o) =>
          o.price === price &&
          Math.abs(o.x - w.x) < 0.14 * h &&
          Math.abs(o.y - w.y) < 0.19 * h,
      )
    )
      continue;
    // Approximate image center, corrected for label size and position.
    const hits = new Map<string, number>();
    for (const height of [42, 39, 45])
      for (let gap = 4; gap <= 56; gap += 3)
        for (let dy = -9; dy <= 6; dy += 3) {
          const hit = nearest(
            pixels,
            w.x * k - (gap + height * 1.375) * u,
            (w.y + w.h / 2) * k + (dy - height / 2) * u,
            height * u,
          );
          if (hit)
            hits.set(hit.id, Math.min(hits.get(hit.id) ?? Infinity, hit.d));
        }
    const [best, next] = [...hits].sort((a, b) => a[1] - b[1]);
    if (
      !best ||
      (next && next[1] - best[1] < 3) ||
      offers.some((o) => o.id === best[0])
    )
      continue;
    const entry = entries.find(
      (e) => [e.collection, e.kind, e.key].join("/") === best[0],
    );
    if (entry)
      offers.push({
        id: best[0],
        name: entry.name,
        price,
        x: w.x,
        y: w.y,
        confidence: 0.78,
      });
  }
  if (offers.length === reading.offers.length) return reading;
  return {
    ...reading,
    offers,
    reliable: false,
    warnings: [
      ...reading.warnings,
      "Check icon-only component prices before using them.",
    ],
  };
}
export async function withComponents(
  scan: Scan,
  reading: Reading,
  entries: Entry[],
  hero: string,
) {
  if (reading.round !== "shop" || !scan.preview) return reading;
  const img = new Image();
  img.src = scan.preview;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return reading;
  ctx.drawImage(img, 0, 0);
  return detectComponents(
    scan,
    reading,
    ctx.getImageData(0, 0, canvas.width, canvas.height),
    entries,
    hero,
  );
}
