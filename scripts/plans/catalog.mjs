import { readFileSync } from "node:fs";
import { specials } from "../../src/context.ts";
/** The app's own library, including the augment and tool cards it adds. */
export function loadCatalog() {
  const entries = ["midway", "dota"]
    .flatMap((collection) =>
      JSON.parse(
        readFileSync(
          new URL(
            "../../reference/" + collection + "/catalog.json",
            import.meta.url,
          ),
          "utf8",
        ),
      ).map((e) => ({ ...e, collection })),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...entries, ...specials(entries)];
}
