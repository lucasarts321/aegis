import type { Entry } from "./reference";

const words = (s: string) =>
  " " +
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim() +
  " ";

/**
 * Finds the items and souvenirs named in a run’s notes, in reading order.
 * The longest name wins its words, so Kaya and Sange is one item and not also
 * a Kaya and a Sange. A separate Sange named elsewhere still counts.
 */
export function mentionFinder(entries: Entry[]) {
  const names = new Map<string, Entry>();
  for (const e of entries) {
    if ((e.kind !== "item" && e.kind !== "souvenir") || e.category === "Recipe")
      continue;
    const key = words(e.name);
    if (!names.has(key) || e.collection === "midway") names.set(key, e);
  }
  const pipe = names.get(" pipe of insight ");
  if (pipe) names.set(" pipe ", pipe);
  const longest = [...names].sort((a, b) => b[0].length - a[0].length);
  return (text: string) => {
    // Double spaces let two names in a row each keep their own boundary.
    let rest = words(text).replaceAll(" ", "  ");
    const found: [number, Entry][] = [];
    for (const [name, entry] of longest) {
      const key = " " + name.trim().replaceAll(" ", "  ") + " ";
      for (let at; (at = rest.indexOf(key)) >= 0;) {
        found.push([at, entry]);
        rest =
          rest.slice(0, at) +
          "|".repeat(key.length) +
          rest.slice(at + key.length);
      }
    }
    return [
      ...new Set(found.sort((a, b) => a[0] - b[0]).map(([, entry]) => entry)),
    ];
  };
}
