import type { Entry } from "./reference";
import type { RescueBoard, Choice } from "./rescue-read";
import type { Scan, Word } from "./vision";

const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\s'’]/g, "")
    .replace(/[.!]$/, "");

// Only the two alternate action labels from the game strings belong here.
// Named souvenirs and the normal Rare/Legendary roll stay in vision.ts.
export function readCrumpyActions(
  scan: Scan,
  entries?: readonly Entry[],
): RescueBoard | undefined {
  const scale = 1440 / scan.height;
  const center = scan.width / 2;
  const boxes = (words: Word[]) =>
    words
      .filter((w) => w.w > 0 && w.h * scale >= 8 && w.h * scale <= 48)
      .map((w) => ({
        x: (w.x + w.w / 2 - center) * scale,
        y: (w.y + w.h / 2) * scale,
        text: w.text,
      }));
  const main = boxes(scan.words);
  const name = main.find(
    (w) =>
      key(w.text) === "crumpy" &&
      w.x < 0 &&
      (Math.abs(w.y - 430) <= 14 || Math.abs(w.y - 475) <= 14),
  );
  if (!name) return;
  const small = name.y > 450,
    step = small ? 341 : 422,
    topY = small ? 610 : 556;
  const count = Math.round(-name.x / (step / 2));
  if (count < 1 || count > 3 || Math.abs(name.x + (step / 2) * count) > 24)
    return;
  const intro = main
    .filter(
      (w) =>
        Math.abs(w.x - name.x) < 183 &&
        Math.abs(w.y - (small ? 515 : 469)) < 14,
    )
    .sort((a, b) => a.x - b.x);
  if (key(intro.map((w) => w.text).join("")) !== "chooseyourreward") return;
  const choices: Choice[] = [];
  let alternate = false;
  const extra = boxes(scan.componentWords ?? []);
  for (let i = 0; i < count; i++) {
    const x = 215 + (i - (count - 1) / 2) * step;
    const inside = (w: { x: number }) => Math.abs(w.x - x) < step / 2 - 12;
    const field = main.filter(
      (w) => inside(w) && w.y >= topY - 27 && w.y <= 990,
    );
    const title = field
      .filter((w) => w.y <= topY + 17)
      .sort((a, b) => (Math.abs(a.y - b.y) < 10 ? a.x - b.x : a.y - b.y));
    if (!title.length) continue;
    const top = key(title.map((w) => w.text).join(""));
    const tail = field
      .filter((w) => w.y > topY + 17 && w.y <= topY + 85)
      .sort((a, b) => (Math.abs(a.y - b.y) < 10 ? a.x - b.x : a.y - b.y));
    const text = top + key(tail.map((w) => w.text).join(""));
    const random = "receivearandomsouvenir";
    const isRandom = top.startsWith("receivea") && text.startsWith(random);
    const trade = top.startsWith("tradeyour") && text.includes("for");
    if (isRandom || trade) alternate = true;
    // Additional text, a price or a signed footer needs direct verification.
    if (
      field.some((w) => w.y > topY + 85) ||
      extra.some((w) => inside(w) && w.y > topY + 85 && w.y <= 990)
    )
      continue;
    if (text === "leave") {
      choices.push({
        key: "leave",
        name: "Leave",
        effect: "Keep current build",
      });
    } else if (isRandom && text === random) {
      choices.push({
        key: "random_souvenir",
        name: "Random Souvenir",
        effect: "Outcome unknown",
      });
    } else if (trade && entries) {
      const names = [
        ...new Set(
          entries.filter((e) => e.kind === "souvenir").map((e) => e.name),
        ),
      ];
      const pairs = names.flatMap((from) => {
        const stem = "tradeyour" + key(from) + "for";
        if (!text.startsWith(stem)) return [];
        return names
          .filter((to) => to !== from && text === stem + key(to))
          .map((to) => ({ from, to }));
      });
      if (pairs.length !== 1) continue;
      const { from, to } = pairs[0];
      choices.push({
        key: "trade_souvenir",
        name: "Trade Souvenir",
        effect: to + " / Give up " + from,
        from,
        to,
      });
    }
  }
  if (!alternate) return;
  const reliable =
    choices.length === count &&
    new Set(choices.map((c) => c.key)).size === count &&
    choices.some((c) => c.key !== "leave");
  return { npc: "Crumpy", choices, reliable };
}
