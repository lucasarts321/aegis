import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Search, X } from "lucide-react";
import { Art, idOf, normalize, useLibrary, type Entry } from "./reference";
import { isInventoryOnly } from "./strategy";
import { isSpecialOffer, shopCapacity, TOOL_OFFERS } from "./special-shop";
import "./picker.css";

const titles = {
  hero: "Choose your hero",
  gear: "Current items & augments",
  souvenirs: "Current souvenirs",
  items: "Shop offers",
  choices: "Souvenir offers",
};
export type PickerMode = keyof typeof titles;
type Props = {
  mode: PickerMode;
  hero: string;
  selected: Entry[];
  extra: Entry[];
  onChange: (entries: Entry[]) => void;
  onClose: () => void;
};

type Group = { name: string; kind: string; entries: Entry[] };

function groups(
  entries: Entry[],
  mode: PickerMode,
  hero: string,
  extra: Entry[],
) {
  const result: Group[] = [];
  const midway = entries.filter((e) => e.collection === "midway");
  function add(name: string, kind: string, list: Entry[]) {
    if (list.length) result.push({ name, kind, entries: list });
  }
  if (mode === "hero") {
    add(
      "Midway heroes",
      "Heroes",
      midway.filter((e) => e.kind === "hero"),
    );
    return result;
  }
  const matchesHero = (e: Entry) => e.hero === hero || e.pool?.includes(hero);
  const inventory = mode === "gear" || mode === "items";
  if (mode === "choices") add("Random rolls", "Augments", extra);
  const allItems = midway.filter((e) => e.kind === "item");
  const items =
    mode === "items" ? allItems.filter((e) => !isInventoryOnly(e)) : allItems;
  if (inventory) {
    const personal = (e: Entry) => matchesHero(e) || e.category === "Revive";
    add(
      hero + " · Equipment",
      "Items",
      items.filter(
        (e) => personal(e) && (mode === "items" || e.category !== "Revive"),
      ),
    );
    add(
      "Special augments",
      "Augments",
      extra.filter((e) => !isSpecialOffer(e)),
    );
    if (mode === "items")
      add("Socket tools & amplifier", "Augments", extra.filter(isSpecialOffer));
    add(
      hero + " · Augments",
      "Augments",
      midway.filter((e) => e.kind === "ability" && e.hero === hero),
    );
  }
  if (mode !== "gear") {
    const relics = midway.filter((e) => e.kind === "souvenir");
    add(hero + " · Souvenirs", "Souvenirs", relics.filter(matchesHero));
  }
  if (inventory) {
    add(
      "More Midway items",
      "Items",
      items.filter((e) => !matchesHero(e) && e.category !== "Revive"),
    );
  }
  if (mode !== "gear") {
    add(
      "More Midway souvenirs",
      "Souvenirs",
      midway.filter((e) => e.kind === "souvenir" && !matchesHero(e)),
    );
  }
  if (inventory) {
    // Prefer mode-specific artwork and rules for overlapping item IDs and names.
    // A hidden Midway consumable can also have a matching base Dota name.
    const keys = new Set(allItems.map((e) => e.key));
    const names = new Set(allItems.map((e) => normalize(e.name)));
    add(
      "Other Dota items",
      "Dota 2",
      entries.filter(
        (e) =>
          e.collection === "dota" &&
          e.kind === "item" &&
          e.category !== "Recipe" &&
          !keys.has(e.key) &&
          !names.has(normalize(e.name)),
      ),
    );
  }
  return result;
}

function matches(entry: Entry, query: string) {
  return (
    normalize(entry.name).includes(query) ||
    normalize(entry.key).includes(query) ||
    entry.name
      .split(/[ -]/)
      .map((word) => word[0])
      .join("")
      .toLowerCase() === query
  );
}

export default function Picker({
  mode,
  hero,
  selected,
  extra,
  onChange,
  onClose,
}: Props) {
  const { entries, error } = useLibrary();
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(() =>
    mode === "items" ? selected.filter((e) => !isInventoryOnly(e)) : selected,
  );
  const [query, type] = useState("");
  const [tab, filter] = useState("All");
  const single = mode === "hero";
  const noun = single
    ? "heroes"
    : mode === "gear" || mode === "items"
      ? "items"
      : "souvenirs";
  const specialCount = draft.filter(isSpecialOffer).length;
  const shopLimit = shopCapacity(specialCount);
  const full = mode === "items" && draft.length >= shopLimit;
  const blocked = (e: Entry) =>
    mode === "items" &&
    (isSpecialOffer(e) ? specialCount >= TOOL_OFFERS : full);
  const catalog = useMemo(
    () => groups(entries, mode, hero, extra),
    [entries, mode, hero, extra],
  );
  const tabs = [...new Set(catalog.map((g) => g.kind))];
  const q = normalize(query);
  const visible = useMemo(
    () =>
      catalog
        .filter((group) => tab === "All" || tab === group.kind)
        .map((group) =>
          q
            ? { ...group, entries: group.entries.filter((e) => matches(e, q)) }
            : group,
        )
        .filter((group) => group.entries.length),
    [catalog, q, tab],
  );
  const ids = new Set(draft.map(idOf));
  const count = visible.reduce((n, group) => n + group.entries.length, 0);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    search.current?.focus();
    return () => modal.close();
  }, []);
  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [tab, query]);

  function apply(next: Entry[]) {
    onChange(next);
    onClose();
  }
  function choose(e: Entry) {
    if (single) return apply([e]);
    const id = idOf(e);
    if (ids.has(id)) setDraft(draft.filter((other) => idOf(other) !== id));
    else if (!blocked(e)) {
      setDraft([...draft, e]);
      requestAnimationFrame(() => {
        const row = strip.current;
        if (row) row.scrollLeft = row.scrollWidth;
      });
    }
    if (query) {
      search.current?.focus();
      search.current?.select();
    }
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="ap-picker"
      aria-labelledby="ap-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div className="ap-body">
        <header>
          <div className="ap-head">
            <div>
              <div className="eyebrow">
                {single ? "Midway of Madness" : hero}
              </div>
              <h2 id="ap-title">{titles[mode]}</h2>
            </div>
            <button type="button" aria-label="Close picker" onClick={onClose}>
              <X size={21} />
            </button>
          </div>
          <div className="ap-tools">
            <div className="ap-query">
              <Search size={18} />
              <input
                ref={search}
                aria-label={"Search " + noun}
                placeholder={
                  mode === "items"
                    ? "Search items, augments or souvenirs"
                    : mode === "gear"
                      ? "Search items or augments"
                      : "Search " + noun
                }
                value={query}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing || !q)
                    return;
                  e.preventDefault();
                  // An exact "Cloak" still works alongside "Trickster Cloak".
                  const matches = visible.flatMap((group) => group.entries);
                  const exact = matches.filter(
                    (entry) => normalize(entry.name) === q,
                  );
                  if (matches.length === 1) choose(matches[0]);
                  else if (exact.length === 1) choose(exact[0]);
                }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    type("");
                    search.current?.focus();
                  }}
                >
                  <X size={15} />
                </button>
              )}
            </div>
            {tabs.length > 1 && (
              <div className="ap-tabs">
                {["All", ...tabs].map((t) => (
                  <button
                    type="button"
                    key={t}
                    aria-pressed={t === tab}
                    onClick={() => {
                      filter(t);
                      search.current?.focus();
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>
        <div className="ap-results" ref={list}>
          {visible.map((group) => (
            <section key={group.name}>
              <h3>
                {group.name} <small>{group.entries.length}</small>
              </h3>
              <div className={"ap-tiles" + (single ? " ap-portraits" : "")}>
                {group.entries.map((e) => {
                  const active = single ? e.name === hero : ids.has(idOf(e));
                  return (
                    <button
                      type="button"
                      key={idOf(e)}
                      aria-label={e.name}
                      title={e.description || e.name}
                      aria-pressed={active}
                      disabled={blocked(e) && !active}
                      onClick={() => choose(e)}
                    >
                      <Art entry={e} className={e.kind} lazy />
                      <span>{e.name}</span>
                      {active && (
                        <strong>
                          <Check size={12} strokeWidth={3} />
                        </strong>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          {!count && (
            <div className="ap-empty" role="status">
              {error ||
                (!entries.length
                  ? "Opening the library…"
                  : "No matches in this view.")}
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    type("");
                    filter("All");
                    search.current?.focus();
                  }}
                >
                  Show all {noun}
                </button>
              )}
            </div>
          )}
        </div>
        {!single && (
          <footer>
            <div className="ap-summary">
              <span role="status">
                {draft.length}
                {mode === "items" ? " / " + shopLimit : ""} selected
                {full
                  ? specialCount < TOOL_OFFERS
                    ? " · Specials only"
                    : " · Limit reached"
                  : ""}
              </span>
              {draft.length > 0 && (
                <button type="button" onClick={() => setDraft([])}>
                  Clear all
                </button>
              )}
            </div>
            <div className="ap-actions">
              <div className="ap-strip" ref={strip}>
                {draft.map((e) => (
                  <button
                    type="button"
                    key={idOf(e)}
                    aria-label={"Remove " + e.name}
                    onClick={() => choose(e)}
                    title={"Remove " + e.name}
                  >
                    <Art entry={e} />
                    <X size={14} />
                  </button>
                ))}
                {!draft.length && (
                  <span>
                    {mode === "items"
                      ? "Select offers, then enter their prices."
                      : "Select all that apply."}
                  </span>
                )}
              </div>
              <button type="button" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="ap-apply"
                onClick={() => apply(draft)}
              >
                Apply
              </button>
            </div>
          </footer>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
