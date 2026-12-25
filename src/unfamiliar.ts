import type { Scan } from "./vision";

// A review flag only. Call after readRescue has declined the frame. The NPC
// block and every card must agree on a single centered row of 2–4 choices.
// Never infer an offer, amount or player action from this fallback.
export function unfamiliarEncounter(scan: Scan): boolean {
  return !!unfamiliarPanel(scan);
}

// The option that commits nothing, if the panel prints one.
export function unfamiliarExit(scan: Scan) {
  return unfamiliarPanel(scan)?.exit;
}

function unfamiliarPanel(
  scan: Scan,
): { exit?: "Leave" | "Take the Gold" } | undefined {
  if (!(scan.height > 0 && scan.width > 0) || !scan.words.length) return;
  const scale = 1440 / scan.height;
  type Box = { x: number; y: number; w: number; h: number; text: string };
  const boxes: Box[] = [];
  for (const word of scan.words) {
    const x = (word.x + word.w / 2 - scan.width / 2) * scale,
      y = (word.y + word.h / 2) * scale;
    if (Math.abs(x) > 920 || y < 140 || y > 1205) continue;
    const text = word.text.trim(),
      h = word.h * scale;
    if (!(word.w > 0 && h >= 9 && h <= 47 && text)) continue;
    if (/^crumpy$/i.test(text) && x < 0 && y < 495) return;
    // A purchase can open the socket prompt before the prior panel fades.
    if (x > 280 && y > 903 && y < 963 && /choose|socket|augment/i.test(text))
      return;
    if (y >= 545 && y <= 573 && /choose/i.test(text) && x >= -430) return;
    if (y < 420 && /^(?:total:?|limited|augments)$/i.test(text)) return;
    if (y > 1110 && /^shop$/i.test(text)) return;
    if (y >= 455 && y <= 677) boxes.push({ x, y, w: word.w * scale, h, text });
  }
  if (boxes.length < 5) return;
  const line = (x: number, y: number, radius: number) =>
    boxes
      .filter((b) => Math.abs(b.x - x) < radius && Math.abs(b.y - y) < 11)
      .sort((a, b) => a.x - b.x);
  const content = (a: Box[]) =>
    a
      .map((b) => b.text)
      .join("")
      .toUpperCase()
      .replace(/\s/g, "");
  const centered = (a: Box[], x: number, d: number) =>
    a.length > 0 &&
    Math.abs((a[0].x - a[0].w / 2 + a.at(-1)!.x + a.at(-1)!.w / 2) / 2 - x) <=
      d;
  const names: string[] = [];
  function card(x: number, last: boolean) {
    for (const y of [601, 619]) {
      const title = line(x, y, 159),
        name = content(title);
      if (
        !centered(title, x, 24) ||
        !/^[+A-Z0-9'&-]{3,32}$/.test(name) ||
        !/[A-Z]{3}/.test(name) ||
        title.some((b) => b.h < 12 || b.h > 26 || /[a-z]/.test(b.text))
      )
        continue;
      names.push(name);
      if (last && name === "LEAVE") return true;
      const detail = line(x, y + 35, 159);
      if (
        centered(detail, x, 35) &&
        /[A-Z]{4}|^\d[\d,]{1,5}$/.test(content(detail))
      )
        return true;
    }
    return false;
  }
  for (const count of [2, 3, 4]) {
    names.length = 0;
    const x = -170.5 * count;
    const head = line(x, 475, 144),
      intro = line(x, 515, 185);
    if (
      !centered(head, x, 28) ||
      head.some((b) => b.h < 23) ||
      !/^([A-Z'-]{3,24})$/.test(content(head)) ||
      !centered(intro, x, 48) ||
      !/[A-Z]{5}/.test(content(intro).replace(/[^A-Z]/g, ""))
    )
      continue;
    if (
      Array.from(
        { length: count },
        (_, i) => 215 + (i - (count - 1) / 2) * 341,
      ).every((cx, i) => card(cx, i === count - 1))
    )
      return {
        exit: names.includes("LEAVE")
          ? "Leave"
          : names.includes("TAKETHEGOLD")
            ? "Take the Gold"
            : undefined,
      };
  }
}
