import type { Entry } from "./reference";
import type { Scan, Word } from "./vision";
import { names, parseCard, type SocketText } from "./socket-text.ts";
import { fullRecipes } from "./recipes.ts";

export type Part = { host: string; roll?: SocketText; owned?: boolean };
export type Bundle = { host: string; parts: Part[] };

const near = (a: number, b: number, d = 5) => Math.abs(a - b) <= d;
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const id = (e: Entry) => [e.collection, e.kind, e.key].join("/");
const tiers =
  /^(?:common|uncommon|rare|legendary|ancient|divine|immortal|eldritch)$/i;
const columns = [1114, 1517, 1920];

// The full shop lists each ingredient underneath the parent price. A row
// may be short (owned or unrolled) or contain a card. Anchor each card to
// its own ingredient, never to the order or cost of historical purchases.
// These observations do not establish either a purchase or a socket index.
export function componentRolls(
  scan: Scan,
  entries: Entry[],
  hero: string,
): Bundle[] {
  const scale = 1440 / scan.height;
  const normal = (a: Word[]) =>
    a
      .filter((w) => w.h * scale >= 7 && w.h * scale < 32 && w.text.trim())
      .map((w) => ({
        text: w.text.trim(),
        x: (w.x - scan.width / 2) * scale + 1720,
        y: w.y * scale,
        w: w.w * scale,
        h: w.h * scale,
      }))
      .sort((a, b) => a.x - b.x);
  const totals = normal(scan.words.filter((w) => /^total:?$/i.test(w.text)));
  const active = columns.filter((x) =>
    totals.some((w) => near(w.x, x - 93, 12) && near(w.y, 340, 8)),
  );
  if (active.length < 2) return [];
  const items = new Map<string, Entry>();
  for (const e of entries) {
    if (e.kind !== "item") continue;
    if (e.collection === "midway" || !items.has(e.key)) items.set(e.key, e);
  }
  const catalog = names(entries, hero);
  const data = [normal(scan.words), normal(scan.componentWords ?? [])];
  const result: Bundle[] = [];
  for (const x of active) {
    const layers = data.map((row) =>
      row.filter((w) => Math.abs(w.x - x) <= 190),
    );
    const [words] = layers;
    const title = (y: number, left: number) =>
      key(
        words
          .filter((w) => w.x >= left && near(w.y, y))
          .map((w) => w.text)
          .join(" "),
      );
    const heading = title(167, x - 190);
    const parents = [...items.values()].filter(
      (e) => key(e.name) === heading && fullRecipes[e.key],
    );
    if (parents.length !== 1) continue;
    const parent = parents[0];
    const recipes = fullRecipes[parent.key];
    const possible = new Set(recipes.flat());
    const rows = words
      .filter((w) => near(w.x, x - 70, 6) && w.y > 390 && w.y < 1080)
      .sort((a, b) => a.y - b.y)
      .flatMap((w) => {
        const label = title(w.y, x - 76);
        const matches = [...possible].filter((k) => {
          const item = items.get(k);
          return item && key(item.name) === label;
        });
        if (matches.length !== 1) return [];
        const item = items.get(matches[0])!;
        return [{ item, y: w.y }];
      });
    // A partial recipe, including an obscured or duplicated ingredient,
    // cannot safely connect earlier purchases to this item.
    const observed = rows
      .map((r) => r.item.key)
      .sort()
      .join("/");
    if (!recipes.some((r) => [...r].sort().join("/") === observed)) continue;
    const parts: Part[] = [];
    for (const { item, y } of rows) {
      const owned = layers.some((row) =>
        row.some(
          (w) =>
            near(w.x, x - 70, 8) &&
            near(w.y, y + 22) &&
            /^owned$/i.test(w.text),
        ),
      );
      const ribbons = words.filter(
        (w) =>
          near(w.x + w.w / 2, x, 8) && near(w.y, y + 154) && tiers.test(w.text),
      );
      if (ribbons.length > 1 || (ribbons.length && owned)) break;
      const part: Part = { host: id(item) };
      if (owned) part.owned = true;
      const badge = ribbons[0];
      if (badge) {
        const tier =
          badge.text[0].toUpperCase() + badge.text.slice(1).toLowerCase();
        const attached = words.some((w) => near(w.y, badge.y + 34));
        part.roll = parseCard(
          layers,
          catalog,
          x - 154,
          x + 74,
          badge.y,
          tier,
          attached ? "attached" : "next",
          -1,
        );
      }
      parts.push(part);
    }
    if (parts.length === rows.length) result.push({ host: id(parent), parts });
  }
  return result;
}
