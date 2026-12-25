import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Check, ImageOff } from "lucide-react";
import { usePcSetup, type PcSetup } from "./pc-setup";
import "./library.css";

export type Entry = {
  collection: "dota" | "midway";
  kind: string;
  name: string;
  key: string;
  category?: string;
  description?: string;
  hero?: string;
  pool?: string[];
  path: string;
  source: string;
};
export const idOf = (e: Entry) => [e.collection, e.kind, e.key].join("/");
export const normalize = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const labels: Record<string, string> = {
  hero: "Heroes",
  item: "Items",
  ability: "Abilities",
  souvenir: "Souvenirs",
  upgrade: "Upgrades",
};

async function catalog(): Promise<Entry[]> {
  if (isTauri()) return invoke("reference_catalog");
  return (
    await Promise.all(
      (["dota", "midway"] as const).map(async (collection) => {
        const r = await fetch("/reference/" + collection + "/catalog.json");
        if (!r.ok) return [];
        return (await r.json()).map((e: Entry) => ({ ...e, collection }));
      }),
    )
  ).flat();
}

/** The Baby Roshan courier, copied from Dota like every other picture. */
export function Courier({ alt = "" }: { alt?: string }) {
  const src = usePicture("midway/baby-roshan.png");
  return src ? <img className="rosh" src={src} alt={alt} /> : null;
}
function usePicture(path: string) {
  const { copied } = useLibrary();
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    imageUrl(path)
      .then((url) => active && setSrc(url))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [path, copied]);
  return src;
}

// Share simultaneous requests between the purchase plan and offer list.
// Bound the native data URL cache even after browsing the whole library.
const cache = new Map<string, Promise<string>>();
function imageUrl(path: string) {
  if (!isTauri()) return Promise.resolve("/reference/" + path);
  const pending = cache.get(path);
  if (pending) return pending;
  const request = invoke<string>("reference_image", { path }).catch((e) => {
    cache.delete(path);
    throw e;
  });
  cache.set(path, request);
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  return request;
}

/** Whether the player has won with this hero, for the check marks. */
export const WonContext = createContext<(hero: string) => boolean>(() => false);

export function Art({
  entry,
  lazy = false,
  className = "",
  tick = false,
}: {
  entry?: Entry;
  lazy?: boolean;
  className?: string;
  /** Darkens a hero already won with and adds a green check. */
  tick?: boolean;
}) {
  const isWon = useContext(WonContext);
  const won = tick && entry?.kind === "hero" && isWon(entry.name);
  const [src, setSrc] = useState("");
  const [error, fail] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const { entries, copied } = useLibrary();
  const path =
    entry?.kind === "hero" &&
    entry.collection === "midway" &&
    !entry.source.includes("_carnival_png")
      ? (entries.find(
          (e) =>
            e.collection === "dota" && e.kind === "hero" && e.key === entry.key,
        )?.path ?? entry.path)
      : entry?.path;
  useEffect(() => {
    setSrc("");
    fail(false);
    if (!path) return;
    let active = true;
    const load = () =>
      imageUrl(path)
        .then((url) => {
          if (active) setSrc(url);
        })
        .catch(() => {
          if (active) fail(true);
        });
    let observer: IntersectionObserver | undefined;
    if (lazy) {
      observer = new IntersectionObserver(
        ([item]) => {
          if (item.isIntersecting) {
            observer?.disconnect();
            void load();
          }
        },
        { rootMargin: "180px" },
      );
      observer.observe(ref.current!);
    } else void load();
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [path, lazy, copied]);
  return (
    <span
      className={"art " + className + (won ? " won" : "")}
      ref={ref}
      aria-hidden="true"
    >
      {error || !path ? (
        <ImageOff size={17} />
      ) : (
        src && (
          <img alt="" src={src} decoding="async" onError={() => fail(true)} />
        )
      )}
      {won && (
        <i className="won-tick">
          <Check size={17} strokeWidth={3.5} />
        </i>
      )}
    </span>
  );
}

function makeIndex(entries: Entry[]) {
  const lookup = new Map<string, Entry>();
  for (const e of [...entries].sort((a, b) =>
    a.collection.localeCompare(b.collection),
  )) {
    for (const alias of [e.key, e.name, e.key.replace(/^dc_|_dc$/g, "")]) {
      lookup.set(e.kind + "/" + normalize(alias), e);
    }
  }
  return (kind: string, name?: string | null) => {
    if (!name) return;
    const raw = name.replace(/^(npc_dota_hero_|item_)/, "");
    const prefix = kind + "/";
    return (
      lookup.get(prefix + normalize(raw)) ??
      lookup.get(prefix + normalize(raw.replace(/^dc_|_dc$/g, "")))
    );
  };
}
type Index = {
  /** Goes up when the pictures from Dota are in place. */
  copied: number;
  setup?: PcSetup;
  chooseDota: (folder?: string) => Promise<void>;
  entries: Entry[];
  error: string;
  find: ReturnType<typeof makeIndex>;
  inspect: (entry: Entry) => void;
  detail?: Entry;
  close: () => void;
};
const IndexContext = createContext<Index>(null!);
export function useLibrary() {
  return useContext(IndexContext);
}
export function ReferenceProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, fail] = useState("");
  const [detail, inspect] = useState<Entry>();
  useEffect(() => {
    catalog()
      .then((list) => {
        if (!list?.length)
          throw Error(
            "No reference art found. Keep the reference folder beside Aegis.exe.",
          );
        setEntries(list.sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch((e) => fail(String(e)));
  }, []);
  const [copied, arrive] = useState(0);
  const [setup, chooseDota] = usePcSetup(arrive);
  const find = useMemo(() => makeIndex(entries), [entries]);
  return (
    <IndexContext.Provider
      value={{
        copied,
        setup,
        chooseDota,
        entries,
        error,
        find,
        inspect,
        detail,
        close: () => inspect(undefined),
      }}
    >
      {children}
    </IndexContext.Provider>
  );
}
